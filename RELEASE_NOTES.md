## What's Changed
* Many fixes for rare edge cases of lost, overwritten, or wrongly deleted grading data in https://github.com/ValentinHerrmann/Examance/pull/447
* When two devices change the same points, Examance asks which version to keep in https://github.com/ValentinHerrmann/Examance/pull/576
* Points and marks written by an AI agent wait for your confirmation more reliably in https://github.com/ValentinHerrmann/Examance/pull/568
* Wrong multiple-choice answers never score below 0 points in https://github.com/ValentinHerrmann/Examance/pull/447
* Single grades in the gradebook are always whole grades (2.5 becomes 2, 2.7 becomes 3) in https://github.com/ValentinHerrmann/Examance/pull/515
* Titles and exam headers print exactly as typed; LaTeX in them is now a switch per exam, so please check the preview before you print again in https://github.com/ValentinHerrmann/Examance/pull/447
* Importing a backup brings back all course details, such as the grading scheme and seating plans, in https://github.com/ValentinHerrmann/Examance/pull/590
* Send up to 250 result e-mails per day and continue a stopped class mail in https://github.com/ValentinHerrmann/Examance/pull/553
* Changing your password or removing a sign-in factor signs out your other devices in https://github.com/ValentinHerrmann/Examance/pull/552
* The server no longer logs single requests or IP addresses in https://github.com/ValentinHerrmann/Examance/pull/550
* Better keyboard and screen-reader support in https://github.com/ValentinHerrmann/Examance/pull/506

**Full Changelog**: https://github.com/ValentinHerrmann/Examance/compare/0.10.7...0.11.0
