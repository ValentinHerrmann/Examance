## What's Changed

### 🤖 AI agents
* Connect AI agents (e.g. Claude Code) to your exercises and exams; the connector updates itself (#361) by @ValentinHerrmann in https://github.com/ValentinHerrmann/Examance/pull/362, https://github.com/ValentinHerrmann/Examance/pull/366
    * You stay in control: every access token gets only the permissions you tick (all off by default) and an expiry date, and you can revoke it at any time with immediate effect
    * Student data stays locked unless your admin allows it, and even then only with a local AI on your own computer
    * Setup instructions at: https://examance.de/settings#agents
* AI suggests points and corrections on scans, and nothing counts until you confirm it (local AI only) (#361) by @ValentinHerrmann in https://github.com/ValentinHerrmann/Examance/pull/365

### ✍️ Grading
* Separate checks for MC answers and AI suggestions (#367, #368) by @ValentinHerrmann in https://github.com/ValentinHerrmann/Examance/pull/369
* Grade exercise by exercise across all students (#236) by @ValentinHerrmann in https://github.com/ValentinHerrmann/Examance/pull/371
* Sample solution shown beside the scan (#237) by @ValentinHerrmann in https://github.com/ValentinHerrmann/Examance/pull/372

### 🎓 Courses
* Keep students across exams and school years, including time extensions (#374) by @ValentinHerrmann in https://github.com/ValentinHerrmann/Examance/pull/376

### 🔧 Maintenance
* Dependency updates by @dependabot[bot] in https://github.com/ValentinHerrmann/Examance/pull/370, https://github.com/ValentinHerrmann/Examance/pull/373

**Full Changelog**: https://github.com/ValentinHerrmann/Examance/compare/0.8.2...0.9.0
