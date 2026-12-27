---
editLink: false
---

# Sign-in and security

Examance protects two things separately: **access to your account** (sign-in factors) and **access to your data** (the encryption key, which only you hold). This page explains both, and what to do when a password, phone or device is lost.

## Sign-in factors {#factors}

You sign in with a **passkey on its own**, or with **two of three factors**:

| Factor | Alone enough? | Can open your encrypted data? |
|---|---|---|
| **Password** | no | yes |
| **Authenticator app** (six-digit codes) | no | no: its secret lives on the server, and six digits carry no entropy to derive a key from |
| **Passkey** (fingerprint, face or device PIN) | yes | depends on the device, see below |

A guessed password alone gets nowhere. On your first sign-in you set up the second factor: a passkey (offered first) or an authenticator app.

**Enrol all three where you can.** Then losing one is merely inconvenient. With exactly two, losing one means only an administrator can get you back in, and only to the account, not to the encrypted data.

![Second factor at first sign-in](../screenshots/pitch/12-signin-second-factor.jpg)

### Settings → Sign-in and security {#security-page}

The **Sign-in and security** section of the settings shows for every factor whether it is set up, when it was last used and whether it can also open your encrypted data. Here you add and remove factors, change your password and replace your codes.

![Sign-in factors](../screenshots/guide/settings-security.jpg)

### Confirm changes {#confirm}

Before you add a passkey or an authenticator app in the settings, or create new backup codes or a new recovery code, you confirm it once more with a factor you already have: passkey, authenticator app or backup code. The password is not enough for this. The first set-up needs no confirmation.

If you are signed in but have lost your only second factor, confirm with a **backup code**. If you have none left, contact your administrator, see [Lost your second factor](#lost-factor).

## Passkeys {#passkeys}

A passkey signs you in with a fingerprint, your face or a device PIN, without a password. Because the device itself checks you, it is enough on its own. After a password sign-in, the passkey prompt opens automatically as the second factor; cancel it to use the authenticator app instead.

Whether a passkey can also **open your encrypted data** depends on the device and the passkey provider. The **Sign-in and security** section shows this per passkey; **Enable data access** sets it up there, without the password. Passkeys stored in Bitwarden currently cannot. Where a passkey cannot, your password and recovery code are responsible for data access.

## Change your password {#change-password}

You can change your password under **Settings → Sign-in and security** directly, without "forgot password". Your data key is re-wrapped in the browser and stored with the new password: nothing is re-encrypted, and you stay signed in. Other devices are signed out and all [AI agent tokens](./agents#revoke) end; your passkeys and your recovery code stay valid.

## Backup codes and the recovery code {#codes}

Two different kinds of codes:

- **Backup codes** stand in for the **authenticator app** when your phone is not at hand. Each works exactly once. Generate new ones in good time, before the last one is used: you confirm that with a second factor too.
- The **recovery code** opens your **encrypted data** if you forget your password. It is shown exactly once: when your key is first stored, and again after every reset. You can replace it under **Sign-in and security**; the previous one stops working. You confirm this once more with your second factor (passkey, authenticator app or backup code).

Keep both **outside the browser**: on paper, or in a password manager.

## Remove a factor {#remove-factor}

A factor can only be removed while **two remain** afterwards and **at least one of them can open your data**. If a removal is refused, the message says which of the two rules it hit.

Removing a factor signs out your other devices at once and ends all [AI agent tokens](./agents#revoke); create new ones for the agents you still use.

## Lost your second factor {#lost-factor}

If your phone or security key is gone, go in this order:

1. When signing in, use a **backup code** instead of the authenticator app. Then add a passkey under **Sign-in and security**, which takes a second backup code to confirm, and remove the lost authenticator app. If you have no code left for it, your administrator helps.
2. Or sign in with **another factor** you set up, for example a passkey on another device. Then remove the lost one and set up a new one.
3. If you have neither, contact your **administrator**, who can reset your sign-in factors. Your password stays valid, and at the next sign-in you set up a new second factor.

**If you suspect that someone else uses your account or knows your password**, tell your administrator so. They then block your current password as well, and you get a link by e-mail to choose a new, different one. Have your **recovery code** ready: you need it once afterwards to open your existing data.

## Forgot your password {#reset-password}

**Forgot password** on the sign-in page resets it:

1. confirm with a second factor (passkey or authenticator app);
2. choose a new password;
3. enter your **recovery code** once, so your existing encrypted data becomes readable again. You get a new recovery code in return. If you skip this step, Examance asks for the code at the next sign-in.

Nothing is re-encrypted. Every device is signed out, and connected [AI agents](./agents#revoke) need a new token.

### Key copy changed on another device {#key-copy}

Your encrypted key copy on the server changes whenever you change or reset your password, create a new recovery code, or add or remove a passkey. Every other browser you use notices this at the next sign-in and asks whether you made the change yourself:

- **If you did**, choose **I changed this myself — accept the new key**. That browser remembers the new key copy and does not ask again.
- **If you did not change anything**, cancel and do not sign in. Tell your administrator: the server may have been tampered with, and accepting would let a forged key copy in.

### Without password and recovery code {#recovery-code}

There is no back door. Without your password and without the recovery code, exams, student data and grading that are already encrypted stay **permanently unreadable**. Your administrator cannot restore them either, because the server never knows the key. Anything you create afterwards is unaffected.

In hybrid mode this includes the results that live only in your browser, so back them up regularly as a [`.examance` archive](./backup).

## Too many failed attempts {#lockout}

After several wrong passwords the account is locked briefly. The wait grows with each further failure and ends by itself. If you see this without having caused it, somebody else is trying to sign in to your account: tell your administrator.

## How your data is encrypted {#encryption}

- Your data key is unlocked **in the browser** with your password, passkey or recovery code (Argon2id, HKDF-SHA-256) and is never transmitted.
- Your password is sent to the server over an encrypted connection (TLS) when you sign in or confirm with it, or set a new one. The server checks it, keeps only an Argon2id hash and never stores or logs the password itself. A passkey sign-in sends no password.
- Everything sensitive is encrypted with AES-256-GCM **before** it is stored or sent: student data and names, scans, annotations and per-exercise scores. The server stores only ciphertext, which stays unreadable even if the server database were breached.
- Pseudonyms are stored only as a code keyed **per exam** with your data key: the server cannot try out names or link a student across exams.
- Every encrypted record is bound to its own place, so ciphertext cannot be swapped between records unnoticed.
- While a tab is unlocked, its session key is kept sealed with a key that cannot leave that tab.
- Stored unencrypted: exercises and exams (their LaTeX source), technical fields such as ids and ordering, and in "All on the server" mode the total score per pseudonym.

The technical details are in [Data flow and security](../data_flow_and_security).

## Retention {#retention}

Exams carry a retention period, after which they can be removed. Student-related data can be deleted individually without losing the exam's statistics, see [Deleting data](./settings#deletion).

After an exam's retention date the installation deletes it automatically: the exam, its student list, scans and results are removed at the next nightly run and erased permanently after another 7 days. In hybrid mode the results are in your browser: as soon as you open the start page or the exam list there, Examance tells you that the exam is gone and asks whether to delete its results. Exercises in your library are kept. The retention periods of your installation are listed in its privacy policy (**Privacy** in the footer).

## Moving to a new address {#domain-move}

When your installation moves to a new address (for example from `examance.valentin-herrmann.com` to `examance.de`), your account, exams and exercises come along: they are on the server. Only a few things belong to the old address itself.

1. **Hybrid mode only: take your results along first.** Results stored only in this browser belong to the old address. Signed in there, Examance shows nothing but a page to take them along: **Move results to the server** (you continue on the new address automatically and can switch back to hybrid there), or **Back up workspace** and [import](./backup#import) the file on the new address. Restore anything you still need from the [trash](./trash#hybrid) first: what you deleted in hybrid mode stays in this browser's trash and cannot be restored after the move. After a cut-over date the old address forwards to the new one, and results left behind can no longer be reached.
2. **Everyone else is forwarded.** If you sign in on the old address with nothing to take along, Examance opens the new one. Sign in there with the same e-mail address; your password manager has the password saved under the old address, so look it up there if it is not suggested.
3. **Your passkey works once more.** Passkeys belong to their address. On the new address, **Use your previous passkey** (below the passkey button) signs you in with your existing passkey in Chrome, Edge and Safari and opens your data as before. Examance then asks you to **create a passkey for the new address** before you continue. Firefox cannot use the old passkey: sign in with your password and authenticator code instead.
4. **Renew bookmarks and the installed app.** Settings only the browser keeps (such as the theme) need to be set once more.
5. Later, remove the passkeys marked "Old address" under [Sign-in and security](#security-page) and the old entry in your password manager.
