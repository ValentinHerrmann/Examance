"""Password length limits, shared by every schema that takes one."""

# Matches the policy already enforced by AdminCreateUserRequest and the `create-user` / `set-password` CLI commands.
PASSWORD_MIN_LENGTH = 12
PASSWORD_MAX_LENGTH = 256
