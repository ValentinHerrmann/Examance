# Audit source patterns (ratchet)

The audit counts source patterns that break behaves and keeps them from growing. You do the
counting yourself with your own search tool; the suite ships no scripts for it. Input: optionally
the path of an audit config and of a baseline file.

1. Find an audit config: the path the person named, else `ui-ux-audit.json` in the project root.
   If there is none, start from the example for IBM Carbon with React,
   `examples/audit-config.carbon-react.json` in the suite's repository
   (<https://github.com/lohbrandt/ui-ux-behaves/blob/main/examples/audit-config.carbon-react.json>).
   Adapt `include` and the `skip` folders to this project's components (ask before writing the
   file), and say which checks fit its design system.
2. For each check in `checks`, search the files matching `include`, minus `exclude` and the
   check's `skip`, for its `pattern`. The patterns are regular expressions with lookaheads and
   inline flags such as `(?i)`, so search in PCRE mode (ripgrep `--pcre2`). If the check has
   `with`, count a file only when it also contains that text. Count hits per file.
3. Ratchet: when the person wants one, compare the counts with `ui-ux-baseline.json` (check → file →
   count). A count that rises is a failure; a count that falls means the baseline should be lowered
   so it cannot rise again. Write or update the baseline only after asking.
4. Report per check: hits, files, the behave key and the fix. Open two or three hits per check and
   say whether each is a real finding or a legitimate exception (for example a search field in a
   toolbar may hide its label). Never claim the code is compliant because the audit is clean: it
   only finds patterns, not missing states.
5. Suggest the next step: fix, raise the baseline with a reason, or tune the config. For CI, the
   same config can drive a small script of your own; the format is plain JSON.
