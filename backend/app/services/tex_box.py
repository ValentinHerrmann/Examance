"""Starts one TeX tool in its own box: `python tex_box.py [--read=PATH …] [--limit=NAME:VALUE …] [--open] [--self-test] JOB_DIR TOOL ARGS…` (docs/dev/latex.md, "The TeX box"). Linux only. Imports nothing but ctypes, errno, os, resource and sys, never the app: it runs before every TeX pass, and any other module doubles its start time."""
from __future__ import annotations

import ctypes
import errno
import os
import sys

# Exit codes TeX tools never use, so the runner can tell "TeX failed" from "TeX never ran".
NO_LANDLOCK = 125
BOX_FAILED = 126
TOOL_MISSING = 127

# What a TeX run reads besides its job folder: programs, libraries, fonts and a distribution's own TeX settings.
_SYSTEM_PATHS = (
    "/usr", "/bin", "/lib", "/lib32", "/lib64", "/etc/ld.so.cache", "/etc/alternatives", "/etc/localtime",
    "/etc/fonts", "/var/cache/fontconfig", "/etc/texmf", "/var/lib/texmf",
)

# Landlock (linux/landlock.h); the call numbers are the same on every architecture.
_CREATE_RULESET, _ADD_RULE, _RESTRICT_SELF = 444, 445, 446
_ASK_VERSION = 1
_RULE_PATH_BENEATH = 1
# A kernel without Landlock, one with it switched off, and a container that forbids the calls.
_NOT_SUPPORTED = (errno.ENOSYS, errno.EOPNOTSUPP, errno.EPERM)
_PR_SET_NO_NEW_PRIVS = 38
SIGXFSZ = 25
_OOM_SCORE = "500"

_EXECUTE, _WRITE_FILE, _READ_FILE, _READ_DIR = 1 << 0, 1 << 1, 1 << 2, 1 << 3
_REMOVE_DIR, _REMOVE_FILE, _MAKE_DIR, _MAKE_REG = 1 << 4, 1 << 5, 1 << 7, 1 << 8
_REFER, _TRUNCATE = 1 << 13, 1 << 14
_READ = _EXECUTE | _READ_FILE | _READ_DIR
_JOB = (
    _READ_FILE | _READ_DIR | _WRITE_FILE | _TRUNCATE | _MAKE_DIR | _MAKE_REG | _REMOVE_DIR | _REMOVE_FILE | _REFER
)
# The only rights a rule on a single file may carry.
_FILE_RIGHTS = _EXECUTE | _WRITE_FILE | _READ_FILE | _TRUNCATE
# How many file rights each Landlock version knows; from version 5 on it is all of them.
_RIGHTS_BY_VERSION = {1: 13, 2: 14, 3: 15, 4: 15}
_ALL_RIGHTS = 16


class _Ruleset(ctypes.Structure):
    _fields_ = (("fs", ctypes.c_uint64), ("net", ctypes.c_uint64), ("scoped", ctypes.c_uint64))


class _PathRule(ctypes.Structure):
    _pack_ = 1
    _fields_ = (("allowed", ctypes.c_uint64), ("parent_fd", ctypes.c_int32))


def _call(libc: ctypes.CDLL, name: str, *args: object) -> int:
    result = int(getattr(libc, name)(*args))
    if result < 0:
        code = ctypes.get_errno()
        raise OSError(code, os.strerror(code))
    return result


def _allow(libc: ctypes.CDLL, ruleset: int, path: str, rights: int) -> None:
    """Grant *rights* below *path*; a path this system does not have needs no rule."""
    try:
        fd = os.open(path, os.O_PATH | os.O_CLOEXEC)  # NOSONAR(S8707) only the runner builds these arguments, from its own folders
    except FileNotFoundError:
        return
    try:
        rule = _PathRule(rights if os.path.isdir(path) else rights & _FILE_RIGHTS, fd)
        _call(libc, "syscall", ctypes.c_long(_ADD_RULE), ruleset, _RULE_PATH_BENEATH, ctypes.byref(rule), 0)
    finally:
        os.close(fd)


def _which(tool: str) -> str | None:
    for folder in os.environ.get("PATH", os.defpath).split(os.pathsep):
        path = os.path.join(folder, tool)
        if os.path.isfile(path) and os.access(path, os.X_OK):
            return path
    return None


def _tex_tree(tool: str) -> list[str]:
    """The TeX installation *tool* belongs to, when it has its own folder (a distribution's lies in the system paths)."""
    folder = os.path.dirname(os.path.realpath(tool))
    while folder != os.path.dirname(folder):
        if os.path.isdir(os.path.join(folder, "texmf-dist")):
            return [folder]
        folder = os.path.dirname(folder)
    return []


def _limit(libc: ctypes.CDLL, limits: list[str]) -> None:
    """Apply `NAME:VALUE` resource limits (AS, CORE, CPU, FSIZE), never above what this process already has."""
    import resource  # not at the top: the runner imports this module on systems without it as well

    for name, value in (item.split(":") for item in limits):
        which = getattr(resource, f"RLIMIT_{name}")
        hard = resource.getrlimit(which)[1]
        allowed = int(value) if hard == resource.RLIM_INFINITY else min(int(value), hard)
        resource.setrlimit(which, (allowed, allowed))
    # Python ignores the "file too large" signal and the tool would inherit that; its default ends the tool.
    libc.signal(SIGXFSZ, None)
    # When the container runs out of memory, the kernel ends TeX before the worker.
    try:
        with open("/proc/self/oom_score_adj", "w", encoding="ascii") as file:
            file.write(_OOM_SCORE)
    except OSError:
        pass


def confine(libc: ctypes.CDLL, job: str, read: list[str]) -> None:
    """Limit this process and all it starts to *job* (read and write), *read* and the system's programs, libraries and fonts; OSError when the system cannot."""
    create = ctypes.c_long(_CREATE_RULESET)
    version = _call(libc, "syscall", create, None, ctypes.c_size_t(0), _ASK_VERSION)
    known = (1 << _RIGHTS_BY_VERSION.get(version, _ALL_RIGHTS)) - 1
    # TCP (version 4) and signals or abstract sockets outside the box (version 6) are handled without any grant.
    attr = _Ruleset(fs=known, net=3 if version >= 4 else 0, scoped=3 if version >= 6 else 0)
    # Each version reads only the fields it knows.
    fields = 1 + (version >= 4) + (version >= 6)
    size = fields * ctypes.sizeof(ctypes.c_uint64)
    ruleset = _call(libc, "syscall", create, ctypes.byref(attr), ctypes.c_size_t(size), 0)
    for path in (*_SYSTEM_PATHS, *read):
        _allow(libc, ruleset, path, _READ & known)
    _allow(libc, ruleset, "/dev/null", (_READ_FILE | _WRITE_FILE | _TRUNCATE) & known)
    _allow(libc, ruleset, job, _JOB & known)
    _call(libc, "prctl", _PR_SET_NO_NEW_PRIVS, 1, 0, 0, 0)
    _call(libc, "syscall", ctypes.c_long(_RESTRICT_SELF), ruleset, 0)
    os.close(ruleset)


def _reads(path: str) -> bool:
    try:
        with open(path, "rb"):
            return True
    except OSError:
        return False


def _enter(libc: ctypes.CDLL, job: str, read: list[str], self_test: bool) -> int:
    """`confine`, as an exit code: 0 or NO_LANDLOCK; OSError for anything unexpected."""
    try:
        confine(libc, job, read)
    except OSError as exc:
        if exc.errno in _NOT_SUPPORTED:
            return NO_LANDLOCK
        raise
    # This file lies outside every granted path.
    return NO_LANDLOCK if self_test and _reads(__file__) else 0


def main(argv: list[str]) -> int:
    options: dict[str, list[str]] = {}
    while argv and argv[0].startswith("--"):
        name, _, value = argv.pop(0).partition("=")
        options.setdefault(name, []).append(value)
    if len(argv) < 2 or not options.keys() <= {"--read", "--limit", "--open", "--self-test"}:
        print("TeX box: wrong arguments", file=sys.stderr)
        return BOX_FAILED
    job, *command = argv
    tool = _which(command[0])
    libc = ctypes.CDLL(None, use_errno=True)
    try:
        _limit(libc, options.get("--limit", []))
        if "--open" not in options:
            read = [*options.get("--read", []), *(_tex_tree(tool) if tool else [])]
            if code := _enter(libc, job, read, "--self-test" in options):
                return code
        if tool is None:
            return TOOL_MISSING
        # Starting a tool is this program's job; the runner passes fixed names, never a shell.
        os.execv(tool, command)  # NOSONAR(S8701,S8705) # noqa: S606
    except (OSError, ValueError) as exc:
        print(f"TeX box: {exc}", file=sys.stderr)
    return BOX_FAILED


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
