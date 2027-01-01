# Administrator guide

This guide is for the school's Class Compass administrators: the people who set up the school, create accounts, look after student records and keep the data safe. The server itself (installation, email settings, backups on disk, restore) is described for the IT person in `docs/OPERATIONS.md` in the Class Compass repository; this guide points there where needed.

The pictures come from the fictional demo school. Every name in them is invented.

In a hurry? See the [quick start for administrators](quick-start-admin.md).

## The administration area

![Administration](../img/en/admin-home.png)

After you sign in you land on **Administration**. **Add classroom** and **Add a teacher account** are the two most common jobs; the tiles open every section, and on the other pages the menu bar does (on a phone or tablet it is one **Section** list). **Help** (top bar) opens these guides. On a phone, tables show each row as a card with its buttons at the bottom.

Administrator accounts sign in with a **password**, unless the school has switched passwords off (see **Passwords** under Accounts and invites): then administrators, like everyone, sign in with a link or code sent by email. Either way an administrator can also add a passkey (see **Passkeys**). Classroom mode and its PIN lock are for teacher accounts only, so an administrator account is never PIN-locked: do not sign in as an administrator on the classroom device. An administrator still sets a PIN in **Profile and PIN**: **Maintenance** asks for it before **Back up now** and **Verify the latest backup**. **Profile and PIN** also holds your **Language**, **Text size** and **Spacing** (Compact, Normal or Large: how much room tables and cards take on the administration pages; buttons keep their size). **Where you are signed in** on the same page lists the browsers signed in to your account (the same section teachers have: see the teacher guide) and signs them out one by one or all but this one; use it after a lost device.

## First setup

The very first administrator account is created on the server by the IT person (`admin:create`, see `docs/OPERATIONS.md`); there is no web registration and no default password. Then, in this order:

1. **School settings**: **School name**, **School timezone** (chosen from a list; Europe/Istanbul is first), **Week starts on**, **Language for new accounts** and the weather (below).
2. **School years and terms**: **New school year** with its dates, then **Add term** for each term. Terms are calendar settings only. Then the year's holidays on **School holidays** (below).
3. **Subjects**: **New subject** with a name in English and/or Turkish. Teachers see the name in their own language when both are given.
4. **Classes**: **Add classroom** / **New class**: **Class name** (for example 3-A), **School year**, **Grade** (a number, for example 3; a new class of grade 1 or 2 starts with the Simple student page, which its teachers can change under **Class setup → Student page**), **Theme** (**Show a larger preview of the theme** opens a bigger picture), **Timezone** (empty = the school timezone), **Sounds** and **Animations**, and the class language.
5. **Accounts**: create the teacher accounts (below).
6. **Teaching assignments**: **Assign a teacher** to a class and a subject. *A teacher sees a class only when they teach a subject in it.*
7. **Students**: fill the classes from the e-Okul lists on **Import students** (below), so teachers find their classes with the students already in. Teachers can also import lists into their own classes (Teacher guide, "Importing a student list"), and you can **Add student** on **Students**.
8. **Modules and media**: decide what the school uses.

![School settings](../img/en/admin-settings.png)

## Accounts and invites

![Accounts](../img/en/admin-accounts.png)

**New account**: **Username** (3–64 letters, digits or . _ @ -), **Name**, **Email**, **Role** (Teacher or Administrator) and **Interface language** (the language the person sees after signing in; they can change it in their profile). Then choose the **First sign-in**:

- **Invite link (recommended)**: a single-use link valid for 7 days. The person chooses a password or email sign-in links (administrators a password; while the school has switched passwords off, everyone gets email sign-in links); teachers then set their classroom PIN. When the account has an email address and the school has set up email, the invite is emailed in the account's language; you can always **Copy link** or show the QR code.
- **Temporary password**: shown to you **once**. Give it to the person safely; they must change it at their first sign-in.

The list shows each account's status (**Active**, **Invite pending** until the invite is used, or **Deactivated**), whether a PIN is set, **Must change password** and how the person signs in (**Sign-in: password** or **Sign-in: email links**). Actions:

- **Reset password**: a new temporary password; the person is signed out everywhere. For an account that uses email links, this switches it back to a password.
- **Clear PIN**: when someone forgot their PIN. They are signed out on every device and set a new PIN.
- **New invite link** / **Revoke invite**.
- **Deactivate** / **Reactivate**: a deactivated person cannot sign in; their records stay. You cannot deactivate yourself, and at least one active administrator must remain.
- **One address, several accounts.** One person may have a teacher and an administrator account with the same address. Every way of signing in then asks **which one**, with one button per account showing its name and role: after Google or the school's sign-in server, after an email link or code (one email for all the accounts on that address; the email does not name them) and after a passkey (see **Passkeys**). An account that already had three sign-in emails in the last 15 minutes is left out of the next email; after 15 minutes it is in it again.
- **Edit**: name, email, interface language. Changing the email revokes open invites, sign-in and reset links and the link to Google or the sign-in server; the new address counts as unproven until the person uses an invite or sign-in link sent to it. Use it when someone has lost their mailbox. People change their own address in **Profile and PIN** → **Email address** with a code sent to the new address, and so do you: in **Edit** your own row shows your address with **You change your own address in your profile, with a code sent to the new address.** A typo there could lock you out, above all while passwords are switched off.

### Passwords

![The Passwords section on Accounts](../img/en/admin-passwords.png)

Above the list, **Passwords** holds one rule for the whole school. Normally teachers choose between a password and email sign-in links, and administrators use a password. **Switch off passwords for everyone** removes passwords altogether: everyone, administrators included, types their email address on the sign-in page and gets a link and a 6-digit code that work once, for 15 minutes. Nobody can guess, reuse or give away a password that does not exist.

- The button works only when the school's email is set up and **every active account has an email address**, your own too; until then the section says what is missing and names the accounts that still need an address.
- Switching passwords off **removes the password of every account** at once, yours included. This cannot be undone. People who are signed in stay signed in, so a lesson that is running is not interrupted.

To switch passwords off:

1. Press **Switch off passwords for everyone**. The window says how many accounts have a password now and warns what happens if the school's email stops working.

![Step 1: the window before the code is sent, with Email me the code](../img/en/admin-passwords-confirm.png)

2. Press **Email me the code**. A 6-digit code goes to your own address; it works for 15 minutes. Typing it shows that sign-in emails reach you, so you cannot lock yourself out by mistake.
3. Type the code under **6-digit code** and press **Switch off passwords for everyone** in the window. **Cancel** closes it and changes nothing.

While passwords are off:

- A new account needs an email address and always gets an invite link, the invite offers no password, **Reset password** is not offered (send a **New invite link** instead) and an email address cannot be removed from an account. The sign-in page shows no password form.
- **Allow passwords again** gives nobody a password back: each person can choose one in their profile (**Use a password instead**) after signing in by email, or you give a temporary password with **Reset password**. Until then they, administrators included, keep signing in by email.
- **If the school's email stops working, nobody can sign in**, administrators included. The IT person then allows passwords again on the server (`signin:allow-passwords`, see `docs/OPERATIONS.md`) and sets a password for an administrator.

### Signing in with a phone

**Signing in with a phone** lets a teacher sign in on a classroom screen without typing anything in front of the class: the screen shows a QR code and four characters, and the teacher scans the code with a phone that is already signed in, compares the characters, types the PIN there and says yes. The teacher guide describes the steps.

- It is **off** until you switch on **Teachers may sign in with their phone**. While it is off, the sign-in page does not offer it.
- **The risk to know first:** somebody can open the sign-in page on a computer of their own and send a teacher its code. If the teacher says yes, that computer is signed in as the teacher: it sees what the teacher sees, can change it, and can copy the students' permanent links, which keep working after it is signed out. The phone warns about this, but only the teacher can tell which screen the code came from. So tell your teachers, before you switch it on: say yes only at a screen you are standing at.
- **If a teacher said yes to the wrong screen:** the teacher signs out everywhere else, changes the PIN and makes new links for the students of the classes (the teacher guide has the steps). If the teacher cannot do it at once, do it from here: under **Accounts**, **Clear PIN** signs the teacher out on every device; under **Students**, **Link** → **Emergency** makes a new link. Then look in **Audit log** at what was changed under that account since the yes.
- Administrator accounts cannot use it, neither on the screen nor on the phone.
- Switching it off stops every code that is still open. Screens that are already signed in stay signed in.
- It works whether passwords are on or off. The phone must be able to open Class Compass at the same address as the screen.
- Yes and no answers and changes of the switch are in **Audit log**; refused and failed tries are counted in the daily sign-in summary under **Notifications**.

### Passkeys

Teachers and administrators can add **passkeys** under **Profile and PIN** → **Passkeys** and then sign in with a fingerprint, face or screen lock (**Sign in with a passkey** on the sign-in page) instead of a password or an email. A passkey works whether passwords are on or off, and it is the quickest way in for an administrator once passwords are switched off. Right after a sign-in by email or Google, the teacher and administrator pages offer to add one (**Sign in faster next time**).

- The list shows **Passkeys: 2** on an account that has them.
- **Remove passkeys** (type the username to confirm) is for a lost or stolen device: every passkey of that account stops working and the person is signed out everywhere. They sign in another way and add new ones. For your own account, remove them one by one in your profile.
- Nobody should add a passkey on the classroom computer; Profile holds the button back on a computer that has been used as a classroom display.
- Passkeys need the site to have a name (a web address, not a bare IP address); an install reached by an IP address does not offer them.
- **One address, several accounts.** A passkey belongs to one account and opens only that one. When other accounts have the same confirmed address and sign in with email links, the sign-in page asks **which one** after the passkey: a button with the passkey's own account, which opens at once, and **Another account with this email address** (**We email you a sign-in link**). The page does not name the other accounts, because a passkey does not prove who reads that mailbox today. The second button sends the ordinary sign-in email to the address; after its code (typed on the same page) or its link, the page lists the accounts on the address by name and role, as after any sign-in email.

### Sign in with Google

![Sign in with Google and its warning on the sign-in page](../img/en/sign-in-google.png)

When the IT person has set it up on the server, the sign-in page also offers **Sign in with Google**. It is a second way in beside email links, never a way to make an account: Google only confirms that the person owns the email address you put on their account. Teachers can always use it; administrators only while their account has no password (while passwords are switched off, or if they kept email links after passwords were allowed again).

- The address on the account must be the person's Google address. Someone with another address keeps using email links.
- The list shows **Google sign-in used** on an account that has signed in this way. If you change the account's email address or deactivate the account, that link is dropped: the next Google sign-in must match the address on the account again.
- An invited teacher may press **Sign in with Google** without opening the invite first: the invite then counts as used, and the account has no password.
- **One address, several accounts.** When one person has two accounts with the same address (for example a teacher account and an administrator account), Google sign-in asks **which one** after Google has confirmed the address: one button per account with its name and role. Only accounts that may use Google are offered (an administrator with a password is not). Each account chosen is linked to the same Google account; an account with that address that is already linked to a different Google account is not offered.
- Google learns that the person signed in to this site and when. No student data goes to Google.
- **Not on a shared computer.** A Google sign-in leaves that Google account, with its mail, open in the browser. The sign-in page says so under the button, and on a computer that has been used as a classroom display it holds the button back and points to the email code instead (**It is my own computer: show Google sign-in** brings it back).

### The public privacy page

![The public privacy page](../img/en/privacy.png)

The site's address followed by `/privacy` opens the [Privacy](privacy.md) guide without an account, in English or Turkish. It says what Class Compass keeps, who sees it and what each way of signing in sends (for Google: only the email address and Google's id for the account). Point parents to it, and give this address as the privacy policy link when the IT person registers Sign in with Google. It names no school: questions go to the school.

### A sign-in server of your own

The IT person can connect one sign-in server of the school's own (any OpenID Connect provider, for example the school's mail server) in the server's settings. The sign-in page then shows it as a **small icon in the corner of the sign-in card**, without words; its name appears when you point at it, and screen readers read it.

- It never makes an account: at the first sign-in the server confirms that the person owns the email address you put on their account. After that the site recognises the person by that server's own ID for them, also if their address on that server changes; changing the address on the account here, or deactivating the account, drops that link.
- Unlike Google, **administrators can use it too**, whether passwords are on or off, because the school itself runs this server.
- When one person has several accounts with the same address (a teacher account and an administrator account), the sign-in asks which one after the server has confirmed the address, as Google sign-in does.
- The icon is not shown on a computer that has been used as a classroom display, for the same reason as Google: signing in would leave that account open in the browser.
- Changing an account's email address means the next sign-in this way must match the new address.

### Notices about accounts

The bell in the administration top bar (also **Notifications** in the section list) shows email address changes, the daily sign-in summary and themes that wait for your approval (see [Themes](#themes)). When someone changes an address in Profile or in **Accounts** → **Edit**, the notice shows the account name and time, never the addresses. If the change is unexpected, check the audit log (record type **Account**) for who made it. If the account may have been taken over, **Deactivate** it and set the correct address in **Edit**. You are not notified of changes you made yourself. Repeated changes to the same account are grouped with a count while the notice is unread. Teachers do not see administrator notices. Notices are kept for 90 days by default.

The current password asked for when someone changes sign-in details or gives access (for example a new address, a PIN, a passkey, a new password, **Use email sign-in links instead**, **Make token** for an AI tool, or **Allow** when an AI app asks to connect) has a limit of its own: after five wrong tries for an account, the next wrong one locks that step for a minute, then two, four and so on up to 30 minutes, from every device. Some actions, such as setting a PIN, can use a sign-in by email link or code, Google, a passkey or the sign-in server from the last 15 minutes instead of asking for the current password. Signing in successfully with the password, completing a password reset by email, or having an administrator reset the password in **Accounts** clears this lock.

### Daily sign-in summary

From 07:00 school time, **Notifications** shows a summary if there were failed sign-ins, lockouts or requests refused by sign-in limits. If the server catches up on a missed summary before 07:00, it reports under yesterday’s date and leaves events after midnight for today’s summary. It counts temporary classroom PIN lockouts and sessions ended after ten wrong PINs, not individual wrong PINs. The summary covers completed hours since the previous summary, up to seven days (24 hours on the first run).

The notice shows the reporting window in school time and **how many, never who**: no credentials, account names, email addresses or IP addresses. Use **Mark as read** on that notice to leave other notices unread. If school email is configured and your account has a verified address (one that a mail has already been used for, for example by signing in with an email link or code, or by confirming a change in Profile), the server also tries to send one email with the same counts in your language; delivery is attempted, not guaranteed, so the notice in **Notifications** is the record. Without a verified address you still get the notice. The email can be switched off on the **Emails** page (**Daily sign-in summary**); the notice stays. On a quiet day there is neither a notice nor an email. Requests blocked by Cloudflare before reaching Class Compass are not counted.

### Emails

**Emails** lists every email Class Compass may send to your account. Open it from **Profile and PIN** (**Emails** → **Choose your emails**), from the bottom of **Notifications**, or from the **Choose your emails** link at the bottom of an email.

- **Emails you choose** have a switch each, saved as soon as you press it: **A theme waits for approval** (on; see [Themes](#themes)) and **Daily sign-in summary** (on; see [Daily sign-in summary](#daily-sign-in-summary)). The notices on **Notifications** appear either way.
- **Always sent** lists the emails that let you sign in and keep the account safe: **Sign-in links and codes** (and password reset links), **Invitation**, **Confirmation codes** and **Email address changes**. They cannot be switched off.
- Every email that can be switched off ends with **Stop these emails** and **Choose your emails**. **Stop these emails** opens a short page without sign-in that asks first; only its button stops that one kind of email, so a mail filter that opens links cannot switch anything off. Mail programs that support one-click unsubscribe (RFC 8058) show their own button for these emails, which does the same. That button is pressed from the mail provider's own servers, so if the school's site is behind Cloudflare (a country rule or Access), the IT person must first let the address `/api/email/stop` through (`docs/OPERATIONS.md` → "Email choices and the stop link"); until then that button does nothing, while the link in the email still works. The page always answers the same way, so a link never reveals whether an account exists. Switching an email back on is only possible here, signed in. Each stop is recorded in the audit log (**Emails stopped with the link in an email**).
- Teachers have their own **Emails** page with the daily email, the lesson-end email and the theme decision email (see the teacher guide). You cannot change another person's choices.
- If your account has no address, or the school has no outgoing email, the top of the page says so, with **Open your profile** or **How outgoing email is set up** (this guide's [Email (SMTP)](#email-smtp) section).

## Email (SMTP)

Class Compass sends email for invites, email sign-in links, password resets, daily sign-in summaries and the other emails listed on the **Emails** page (see [Emails](#emails)). Email is configured by the IT person on the server, not in the browser: `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS` and `SMTP_FROM` in the server's settings file (see `docs/OPERATIONS.md`).

- **Port 465** uses implicit TLS; **port 587** (the default) must offer STARTTLS. Class Compass never sends email without encryption and checks the mail server's certificate, so a relay without TLS will not work.
- **School settings** shows whether email works: "Password reset by email is available" or "Password reset by email is off (no email server configured)".
- **Without email**, accounts that sign in with email links **cannot sign in**. **Maintenance** warns about them; give them a temporary password (**Reset password**) or a new invite link.

## School year and new-year rollover

**School years and terms**: edit dates and terms, and **Archive** a year. An archived year is read-only: nothing in it can change until it is unarchived; its reports stay available.

At the end of the year use **Maintenance** → **New school year**:

1. **From the year**, the **New year’s name**, **First day** and **Last day**. They are filled in with the old year moved on by one year; change them as needed (the dates have a calendar). Under the buttons a line says what is still missing.
2. Choose: **Create the classes again (grade + 1)**, **Keep the same teachers and subjects**, **Move the students up on the first day**, **Archive the old year (read-only)**.
3. **Preview**. Each class can be switched off (for example a final grade that graduates: it is not created again and nobody moves up from it) and new names can be changed. After any change, **Preview again**.
4. **Start the new year**: type the old year's name to confirm. Everything happens at once and is recorded in the audit log. History stays with the students.

Single classes can also be moved with **Classes** → **Promote class**.

## School holidays

![School holidays](../img/en/admin-holidays.png)

**School holidays** is the holiday calendar of each school year: the days without school. Choose the **School year**, then:

- **Add a holiday**: a name (in English, Turkish or both, for example *Semester break* / *Yarıyıl tatili*), a **Start date** and an **End date** (the same date for one day). The dates must be inside the school year. **Edit** and **Delete** are on each row; deleting asks once more on the page.
- **Add Turkish public holidays for this school year** adds the fixed-date national holidays that fall inside the year, one day each: 1 January, 23 April, 1 May, 19 May, 15 July, 30 August and 29 October. A day already on the calendar is skipped, so pressing it twice adds nothing.
- **Ramazan Bayramı and Kurban Bayramı move every year**, so they are not in the built-in list: add them by hand with **Add a holiday**, with the dates the ministry announces, and the semester break too. Class Compass looks nothing up on the internet. Half days are not supported.

What a holiday changes:

- **Reports** leave holidays out of every school-day count: attendance coverage (days recorded / school days), the school days of a student in the class, and the school days of the school-wide usage report. A week made only of holidays says **no school**, never 0 or "not recorded".
- The **Daily assistant** has nobody on duty on a holiday.
- On the **classroom screen** a calm note says that today is a holiday (with its name). A teacher can still **Start lesson**, for a make-up lesson; such a lesson counts like any other, but attendance taken that day is not counted in the attendance tables (it is still no school day) and nobody is the daily assistant.

Holidays of an archived year cannot be changed. Every change is in the audit log.

## Classes and teaching assignments

**Classes**: **New class**, **Edit class** (name, grade, theme, timezone, sounds, animations, class language and student page language), **Archive** (read-only; can be unarchived) and **Promote class** (moves every current student into a class of another school year; create that class first).

**Teaching assignments**: **Assign a teacher** (teacher, class, subject). **End assignment** when a teacher stops teaching a class: they no longer see it, their lesson records stay, and their reports cover only the days they taught. **Show ended assignments** lists old ones.

## Modules and media

![Modules and media](../img/en/admin-modules.png)

The page has five tabs: **Modules**, **Photos and media**, **Default goals**, **Default achievements** and **Kind words**.

- **Teacher modules**: modules switched off here are hidden for every teacher. Teachers switch the others on or off per class and subject.
- **School-wide modules**: **Super Speakers** (off by default). See the [Super Speakers guide](super-speakers.md).
- **Students' own avatar pictures** (on the **Photos and media** tab, off by default): students send their own picture as an avatar and a teacher checks each one (photos of the student or anyone they know are not allowed). Teachers then turn it on per class. Under the switches, **Uploaded avatar pictures** lets you check pictures for any student like a teacher, and **Delete all uploaded pictures** (type `DELETE PICTURES`) deletes every waiting and approved picture at once. Approved pictures are backed up like other uploads; waiting pictures are never in a backup or an export; a deleted picture is gone at once, and copies in earlier backups go when those backups expire. While the switch is off nobody sees an uploaded picture; approved ones come back when it is on again. You still see the list (names only, no pictures) so you can remove pictures or say **Not this one**; it also lists students who have no class any more, so their pictures can be removed.
- **Photos, audio, video and documents**: **Student photos**, **Photo evidence**, **Audio evidence** and **Video evidence** stay **off until consent is confirmed**. Turn them on only after the school has confirmed consent and its KVKK position. **Document evidence** (text, links and documents) is on by default and can be switched off.
- **Video evidence** (off by default): students and teachers record a video in the page (with the camera of the computer, phone or tablet; on a phone or tablet the camera app is a second choice) or add one (MP4, MOV or WebM, up to 3 minutes and 90 MB by default: `UPLOAD_VIDEO_MAX_MB`, at most 150, kept under Cloudflare's 100 MB request limit). Videos usually show children's faces and voices: switch this on only with the consent the school needs. While it is off the buttons are hidden and the server refuses video uploads; videos already added stay and can still be watched by the same people. Videos are stored as sent (the server does not re-encode them); location and device tags in MP4, MOV and WebM files are removed without changing the picture, but some cameras store a place in ways that cannot be removed without re-encoding. A video recorded with **Start recording** in the page carries no location; one made with a phone's camera app (**Use the camera app instead**, or added from a file) is what that app wrote, so ask students to record with **Start recording** and families to switch off location in the camera app's settings. Only the student, their teachers and administrators can watch a video; videos count towards each student's upload space (`UPLOAD_STUDENT_QUOTA_MB`, 100 MB by default: raise it on the server when videos are on) and are in backups, exports and erasure like every other file. Behind Cloudflare an upload over 100 MB is refused by Cloudflare itself, so keep `UPLOAD_VIDEO_MAX_MB` under 100 there (see OPERATIONS).
- **Default goals**: **Archive** (at the right of each row) removes a default category or goal from every class (goals students already have are kept); **Restore** brings it back. Teachers can also hide a default for their own classes only. The same tab holds the **Default sentence starters** that students can tap to begin writing (see the Teacher guide, "Sentence starters"): **Archive** removes a starter from every class at the school.
- **Default achievements**: archive a built-in achievement for every class, or restore it. Achievements with the same name show their tier (for example "· Bronze"). Achievements already given are kept.
- **Kind words**: **Blocked words** and **Allowed words** for the whole school (one per line; an allowed word wins), and how long a goal must be (**Words a goal needs at least**, default 3, and **Letters a goal needs at least**, default 12).

*Turning a module off hides it but keeps all of its data.*

![Modules and media: Photos and media with the uploaded avatar pictures](../img/en/admin-media.png)

**Teacher character picture uploads** is a separate switch, off by default. A teacher confirms
that each Class Points picture shows no real child or private person and may be used in class.
Under **Class Points character pictures → List character pictures**, you can see the names and
owners (not the pictures) and delete an entry even with uploads off. The list shows teachers'
uploads; switch on **Show built-in pictures** to see the ready-made characters every teacher has
as well. Turning the upload switch off does not hide pictures already in use.

## Themes

![Importing a theme](../img/en/admin-themes.png)

A theme sets the colours, letters, shapes, mascot, pictures, sounds and celebrations of the classroom screen, the student pages and the Super Speakers board. **Themes** lists the **Built-in themes** (with **Preview**) and the themes your school imported. Teachers choose a theme for their classes in Class settings; you choose one in **Classes** and for the Super Speakers board.

A theme can come as a **picture bundle (.cctheme)** or a **recolour (.json)**. A picture bundle can bring its own static pictures. A recolour changes colours, letters, shapes, frames, movement and sounds but uses the built-in theme's pictures. Neither format can run a program or fetch a picture from another site.

### Make your own version

In **Built-in themes**, choose **Make my own version**. The look editor opens right away. The copy keeps the original pictures for free and never changes the original. You can rename it or try new colours; resetting takes you back to the look you started with. Choose **Save as draft**, then review and publish it from **Themes** when it is ready. You can make another copy of the same theme at any time. **Change pictures** is optional.

### Making a theme with pictures

On **Admin → Themes**, start a build, choose a built-in theme and describe the mascot, scene and style.
A recolour package is optional.
Or ask **Admin → Assistant**, for example, “Make a theme about a fox in an autumn forest.” The Assistant
designs the colours, frame and sounds and asks before making a batch. The school pays for each picture.
Start with the idle mascot. Use **Look at the pictures** to review it before asking for the other poses,
the scene and the rest. If your Assistant model passed the picture test, you can ask it how the built-in or generated pictures look. Name the theme; you do not need the build ID. It cannot see uploaded or refused pictures, and looking does not make or save pictures. Save as a draft on the build page.
Preview and publish it yourself on **Admin → Themes**. The build is deleted 30 days after its last change;
a saved draft is kept separately.

The school's tested picture provider receives the picture descriptions, the colours and, when needed, pictures
made in the same build. It does not receive the theme key, name or description, uploads or school data. Do not put names of children,
staff, classes or the school in the descriptions.

**Import and publish a picture bundle**

1. Choose a `.cctheme` file under **Import a theme**. Choose **A new theme**, or choose the matching key to replace, and press **Import as draft**. A replacement leaves the published revision in place. If the bundle is refused, the check result names the problem and the picture slot when applicable.
2. In **Preview**, try **Calm**, **Balanced**, and **Full**, and review the classroom, student and Super Speakers samples, the mascot and the celebration. Check that the pictures suit children, have no identifying details and that the school has permission to use them.
3. Tick the review statement and press **Publish revision …**. Only that revision goes live. **Disable** takes it down, but cannot call back a file someone has already downloaded. **Export** downloads an imported bundle; for a built-in choose **Export bundle**. While a replacement waits for review, Preview and Export show the revision number and offer both the published and pending revisions. Pictures use upload storage and are included in full local backups.

![Reviewing and publishing a picture theme revision](../img/en/admin-theme-bundle.png)

**Import a recolour**

1. Under **Import a theme**, choose a **.json** theme file or paste its text into **Theme package (JSON)**, and press **Check package**.
2. **Check result** lists the errors (for example text that is too pale to read on its background, or a sound that is too long or too loud: fix them in the file, or in the text box, and check again) and **Notes**. A note does not stop you. Nothing is saved yet.
3. Look at the preview: **Classroom screen**, **Student page**, **Super Speakers board**, **Celebration** (**Play the celebration**), the mascot and pictures, **Sounds** (play every one) and **Contrast** (every colour pair with its ratio).
4. **Save as draft**. A draft can only be previewed. When you are happy, press **Enable** in the list: teachers can then choose the theme. **Replace the saved theme "…"** updates a theme that already exists with the same key.

**Make new theme pictures**

1. Under **Make a new theme**, choose **Describe your theme**. Enter your idea, choose Light or Dark, and add optional mascot and place hints. Keep names out of the description. If the school has no chat model, open **Assistant connections** first. Review the design, then approve one picture for the mascot and one batch for the other pictures. Keep the guided page open or reopen the theme when the pictures are ready; the draft then saves itself. **More options** is for administrators with a complete JSON theme file; the picture editor below is also available for individual changes.
2. Make and review your own **Resting mascot** before buying other poses. You can make illustrations without it. Open **Show what is sent** at confirmation to see the exact prompts and check the number of pictures before agreeing to pay. The confirmation tells you when no model picture will be sent; uploaded pictures are never sent as references.
3. On a picture card, use **Try again**, or write and **Save extra words** first to guide the next try. You can also **Upload picture** (PNG, JPEG or WebP) after confirming the school may use it. Choose **Its own picture**, **Built-in theme’s picture** or **No picture**. If a picture is refused more than once, the card explains what went wrong and that each try counts. Open **Change pictures** from the guided page, or **Open picture choices** from the Assistant. Editing the extra words, choosing **Built-in theme’s picture** or **No picture**, or using **Upload picture** does not spend a picture. The card texture is plain grain. The Assistant does not take extra words for it, and any words saved for it in the past are not sent. After a cut-off, the next request asks for a much smaller subject. Read it under **Show what is sent** before choosing **Make**. The bulk buttons skip slots explicitly set to **Built-in theme’s picture** or **No picture**. Choosing either closes the warning without spending a picture. If the resting mascot has its own picture, any pose without one reuses it. If none has its own picture, each choice is kept, including **No picture** and pictures borrowed from other themes. If another pose has its own picture but the resting mascot does not, all five use the built-in theme’s mascot. Make or upload your own resting mascot before paying for another pose. You can make illustrations without it. The build page keeps a small preview of the last refused provider picture if it could be decoded; only administrators can see it, and it is not used in the theme.
4. Up to three pictures can be made at once. **Stop** removes only those still waiting; the pictures already sent still count. If the app restarts, waiting pictures are cancelled without charge. A picture already being made may still count; the app does not send it again. Making the whole set takes 24 pictures before retries (one fewer for a dark theme), and retries count too. The empty and filled counter pieces can go in the same request. If the empty piece fails, the filled one is not sent or charged. The default is 60 pictures a day per person; check the remaining allowances and see [Theme pictures](#theme-pictures) for the settings.
5. Save any changes to descriptions and extra words, then check **Go to live preview** and choose **Save as draft**. This does not publish anything. Review the saved draft on **Themes**, tick the review statement and press **Publish revision …** yourself to make that revision live. If you no longer have the build, **Change this theme** can reopen a saved picture theme. Its pictures are treated as uploads and never sent to a provider; review the starting descriptions before buying new pictures.

In the Assistant, choosing **Built-in theme’s picture** or **No picture** for **Resting mascot** takes you to the other pictures, or to saving if there are no pictures left to make. On a copy, the extra built-in celebration pictures stay only while all three celebration cards use the built-in pictures.

### Changing the look without buying pictures

Open **Change this theme** beside a saved theme, or **Change the look** on a design or build. Choose **Colours** to set the main colour and **Sounds** to pick an instrument and listen. The classroom preview is beside the settings; on a phone, tap its heading to fold it away. **All settings** opens the finer controls.

Changes save to the working copy. An unfinished setting does not stop other changes from saving. If you open the editor while pictures are being made, choose **Save as draft** yourself. If you change the look after ordering the first picture, you still need to press Save after signing out or opening the theme on another device. This also holds when you go on in the Assistant. Changes you only approved in the Assistant don't need this. Closing the editor does not save a draft for review. If a colour is hard to read, choose one of the offered alternatives or try another colour. **Undo** takes back a change. **Change it in words** asks the school’s chat model for a suggestion; compare it and choose **Use it** to apply it. None of this makes or replaces pictures. Save as a draft, then review it before enabling it. A teacher’s theme is read-only for you; return it with a note if the teacher needs to make a change.

**On a narrow screen,** the sample podium is a standings list and the contrast results can sit below their labels. When adding a class, the larger theme preview gives the sample student's name its own line.

**What the preview shows.** Under **Scene, frames, background animation and sets** you see which built-in theme the pictures come from, how the boxes are framed, whether pictures drift in the background, the frame around the achievements and the avatar families shown first in the avatar picker. Use **Motion on** and **Motion off** to see the classroom picture with and without the drifting pictures: in class they are not shown when the class's **Animations** switch is off or the device asks for less motion. Writing on the screen stays on plain cards or in free places that no picture covers. Avatars the children already chose never change with the theme. Look at a new theme on the classroom display itself before you enable it for all classes.

**Notes you may see.** Some pictures of the built-in theme lie under text: the page pattern, the texture of the cards and the picture in the top bar. When the text of the new theme would be hard to read on one of them, that picture is left out and a note says so; the place is then plain. A theme may also be **dark**, with light writing on dark cards. Its scene and mascot keep their bright colours, so look at the preview carefully. A file made for an older version can still hold drawings, a frame or falling snow; these are left out, and a note says so. Such a file must name one of today's six built-in themes as its base, otherwise the check shows an error.

**Sounds of a theme.** A package can choose the **instrument** (plain tones, bells, marimba, chimes or a music box), how high, loud and quick the sounds are, and bring its own short sounds for single moments, such as the start of the lesson or the end of the timer. The preview says **Instrument: …** and plays each sound. The class volume and the sound switches always decide whether and how loudly anything plays.

**The six built-in themes** have painted pictures, frames and sounds of their own:

- **Explorer** (the default): a camp in the hills, Compy the compass explorer, boxes with a torn paper edge and a stitched line, a paper plane, a leaf and a bird that cross the screen now and then, and a warm marimba.
- **Deep Sea**: a coral reef, Deniz the turtle, boxes with a wavy edge, shells that open on a pearl as the class counter fills, slowly rising bubbles, and low, soft chimes.
- **Football Day**: a school pitch on a sunny day, Bramble the hedgehog in goalkeeper's gloves, a lesson box with a softly waved edge and a stitched line, footballs that land in a goal as the class counter fills, a butterfly, a daisy and a leaf that drift by, and a quick marimba.
- **Arena**: a bright play court with soft, curved rails, Tavi the leaf-eared runner, straight boxes and a dashed court line around the lesson routine, a padded bumper at one corner of the timer, wheels that fill their sockets as the class counter fills, a seed, a ball and a gust of wind that cross the screen now and then, and quick bells like a scoreboard.
- **Pop Stage**: a concert stage with velvet curtains and warm spotlights, Luma the rabbit singer, plain straight boxes with a thin line inside the timer and a small glint at one corner of the lesson box, lamps that turn into stars as the class counter fills, a bow, a heart and a twinkle that pass slowly, and clear little bells.
- **Strawberry Milk**: a pink meadow with a rainbow and strawberry plants, Pamuk the bunny with a yellow bow, boxes with a scalloped edge like icing, a candy stripe around the lesson box and the timer, small stars at the corners, blossoms that turn into strawberries as the class counter fills, a daisy, a heart and a sparkle that drift by, and a gentle music box.

**Where the pictures appear.** The drifting pictures are on the classroom screen only. The scene also stands behind the Super Speakers board and, except on a phone, the scorer's screen. The students' own pages show a strip of the scene at the top and the theme's faint pattern. The teacher and admin pages use Explorer's colours and pattern, without a scene. For a class that needs a calmer screen, every theme has the **Simple look** switch in the class's **Classroom display** settings.

**Theme drafts from teachers.** A teacher can ask their assistant to design a theme and save it as a draft (see [Assistant chat](#assistant-chat)). Such a draft appears in the list with **Proposed by** and the teacher's name. It is never enabled or given to a class by itself: look at **Preview**, talk to the teacher if needed, then **Enable** or **Delete** it. A teacher can have up to 5 drafts waiting, and all teachers together up to 10; teachers' waiting drafts never count against your own limit of imported themes.

**Proposals arrive by email.** When a teacher proposes a theme, every administrator gets a notice on **Notifications** ("… proposed a theme", with the theme's name and whether it still waits) and, if your account has an email address and the school sends email, one email with the theme's name, the teacher's name and **Open the draft**, which opens **Themes** with the draft's preview open and its **Enable** and **Delete** beside the preview's title (you sign in first if needed). The email never contains the package or any picture. You get one email per waiting draft, not one per change. Switch the emails off or on with **A theme waits for approval** on the **Emails** page (see [Emails](#emails)); the notice appears either way. When you **Enable** a teacher's draft the teacher hears that it was approved, and when you **Delete** a waiting draft they hear that it was not, by a notice and (if they have not switched it off) an email. Nothing is sent about your own drafts.

![A teacher's theme draft with Proposed by and the teacher's name](../img/en/admin-theme-draft.png)

In the list: **Disable** hides a theme from new choices (classes that use it keep their choice and show it again when you enable it), **Export** downloads its package to share or change, and **Delete** removes it after a confirmation; classes and the board that used it move to the default theme, **Explorer**. Up to 30 imported themes. Every change is in the audit log.

The full technical description (every colour and limit, the frames, the sounds, dark themes, a recipe for a complete theme) is `docs/THEMING.md` in the repository; the AI tools can read it too ([AI tools](ai-tools.md)).

## AI tools

**AI tools** (administration menu) lets teachers connect an AI assistant such as Claude to Class Compass. It is off by default, and student names stay inside the school until you, with the school's KVKK contact, decide otherwise. Everything about it is in the [AI tools guide](ai-tools.md). The page starts with a **Setup checklist**: switch AI tools on, what the student data switch means, allow the return hosts of Claude (`claude.ai`) and ChatGPT (`chatgpt.com`) in one click, the Cloudflare Access note and whether a first tool call worked; each line says **Done**, **To do**, **Note** or **Check yourself**. Teachers then follow **Profile → AI tools → Connect an AI app** ([setup checklist](ai-tools.md#for-administrators-switch-it-on)).

## Assistant connections

![Assistant connections with one tested school connection](../img/en/ai-connections.png)

**AI tools** → **Assistant connections** is where you connect the school's own account with an AI provider, for the assistant inside Class Compass. Nothing is connected until you add a connection. It is the first part of the **AI tools** page, above the settings for AI apps (MCP).

Teachers use these connections on their **Assistant** page once you switch the assistant chat on (see [Assistant chat](#assistant-chat) below).

**Add connection** asks for:

- **Kind of connection**: Anthropic (Claude), OpenAI, Google Gemini, OpenRouter, or an **OpenAI-compatible server** (for example Mistral, Groq, or a model running on the school's own server such as Ollama). For an OpenAI-compatible server you give its **Address (base URL)**; tick **This address is on this server or the school's network** only when it really is local (a local address or plain http is refused without the tick; cloud metadata addresses are always refused). Changing the address or the tick later removes the saved key, so it is never sent to the new address: paste the key again in the same edit.
- **Name**: what teachers see.
- **API key**: pasted once and stored sealed. Nobody can see it again, administrators included. To change it, edit the connection and paste a new one. For OpenRouter you can leave it empty and use **Connect OpenRouter** after saving: you sign in at OpenRouter and come back to Class Compass, which then stores the key it receives.
- **Models, one per line**: the exact model names of the provider.
- **Monthly budget (tokens)** for everyone together and **Messages a day per teacher**. Empty means no limit.
- The **data processor confirmation** (KVKK): tick it only when the school has agreed to use this provider. Messages sent to the assistant go to the provider; while **Student data to AI tools** is off it only ever sees pseudonyms.

**Test model: …** sends tiny requests with no school data: one asks for a word, another asks the model to use a test tool, and a third shows it a small square of a random colour and asks for its colour in one word (a model that names it is listed with "reads pictures"; this never makes the test fail). The result says in words whether text works and whether tools work; the assistant needs both. When text works but the request with tools fails (many small local models refuse tools), the result says "text works, but the request with tools failed" with the reason. The assistant always sends its tools, so it cannot use such a model, whatever its thinking level. This is not only about small models: OpenAI's own guide says (December 2026) that GPT-6 Astra and GPT-6.1 Sol do not support tools over the interface Class Compass uses. The test tells you for each model. Models that think before answering get room for it; if one still runs out before writing anything, the result says the model used up its answer limit. The list shows each model as "tested with tools", "text only, tools did not work" or "not tested", the usage this month (messages and tokens, never what was written) and the status.

**Thinking level.** Each model has a choice of how hard it thinks before it answers in the assistant chat. It starts at **Provider's default**: the provider decides. More thinking is slower and costs more, and it uses part of the room for the answer: through OpenRouter, **Highest** and **Very high** can take about 95 % of it on some models. If answers stop because the answer limit is used up, choose a lower level. **Test model: …** also finds out which levels the model accepts; before a test there is nothing to choose. Only levels that were not refused are offered, and the refused ones are named under the choice. "(not tried)" means that the test did not ask about that level: choose it and test again to check it. Some models accept no level, and for some the test cannot find out; the line then says so. If a model later refuses the chosen level in a chat, the assistant asks once more without it, the chat says so once, and the level is marked as refused here. It is offered again only when a new test does not refuse it. A new server address sets every model back to **Provider's default**.

**School default** → **Connection and model the assistant uses** chooses the connection and model the assistant uses. **Teachers may add their own connection** (off by default) lets teachers add a personal Anthropic, OpenAI, Gemini or OpenRouter connection on their Profile, used only by them; they cannot add server addresses. On a screen that a teacher signed in with a phone, adding, changing or testing one asks for the PIN (or the password) again. Switching it off again stops their use, their tests and their sign-ins with a provider (they can still delete them). Teachers see the school default on their Profile only while it is ready to use.

**Edit** changes the name, models, limits, key or **Connection in use**; **Delete** erases the key at once (usage numbers stay). Every change is in the audit log, never with the key.

### Theme pictures

**Theme pictures** (under **School default**) sets up the school's picture connection. Administrators can make pictures in **Themes**. Teachers can always use **My themes** to copy and change a built-in theme. Turn on teacher pictures to let them make new pictures.

- **Which connections can make pictures**: a school connection to OpenAI, Google Gemini, OpenRouter or an OpenAI-compatible server, with a model that makes pictures (for example an OpenAI GPT image model, a Gemini image model or Imagen). Anthropic makes no pictures. In the list, such a connection has **Test picture generation: …** next to each model: it asks for a plain red circle on white, then for the same circle in blue from that first picture, and says whether the model makes pictures and whether it can work from a reference picture. Both test pictures count against the limits below. The list shows each model as "makes pictures", "makes pictures, also from a reference", "picture test failed" or "pictures not tested".
- **Picture connection and model**: the one connection theme pictures are made with. It is separate from the assistant's default, so the assistant may use a provider that makes no pictures. Pictures are never made with a teacher's own connection. Deleting the connection, or removing the model from its list, clears the choice.
- Until a picture connection is chosen, ready (on, with a key, within its token budget) and its model has passed **Test picture generation: …**, a note says what is missing. Then the page says **Ready: administrators can make theme pictures with …**. Administrators may always make theme pictures from then on.
- **Teachers may make theme pictures** (off by default): controls whether teachers can make pictures for their own themes. Teachers have up to 60 pictures per school month on top of the limits below. Turning this setting off stops their waiting pictures. The **AI tools are on** switch for AI apps does not control the picture maker on **Themes**.
- **Pictures a month** (150; on the picture connection, everyone together), **Pictures a day per person** (20) and **Pictures per theme** (60, retries included), then **Save picture limits**. Each limit is a whole number (pictures a month up to 10,000, the others up to 1,000). A picture is counted before it is requested. It is given back when the provider refused the request outright; it stays counted when the picture was stopped after the provider started working on it (a time-out, or some safety blocks), because that may have cost money. When a limit stops **Test picture generation: …**, the result says which limit, and nothing more is sent. The page shows the pictures made this month on the picture connection, and each connection's usage shows its pictures.

### Sign in with ChatGPT

A ChatGPT account cannot be connected yet: OpenAI must first approve Class Compass for "Sign in with ChatGPT". Until then the option is shown as **Not available yet**. To apply, the school (or whoever runs the server) asks OpenAI for access through the OpenAI developer platform (platform.openai.com, the help and contact pages), describing a school app that lets teachers use their ChatGPT account. When OpenAI gives a client id and the sign-in addresses, the server's operator sets `AI_CHATGPT_SIGNIN=true` and the other `AI_CHATGPT_*` values in the server settings and restarts it; after that **Sign in with ChatGPT** can be added like the other kinds. Until then, an OpenAI API key works with **OpenAI**.

## Assistant chat

**AI tools** → **Assistant chat** (under **Assistant connections**) lets teachers chat with an AI model on their **Assistant** page. It is off by default.

- **Teachers can use the assistant chat** can be switched on only when there is a school connection that is ready (on, tested with a key, within its budget). The chat also needs **AI tools are on** further down the page: it uses the same tools and sends what the AI tools would send ([what leaves the school](ai-tools.md#the-assistant-chat)). With either switch off, teachers see why on their page.
- The assistant reads with each teacher's own permissions and changes something only after the teacher presses **Yes** on its card. Changes are in the audit log under the teacher's name, "through an AI tool".
- **Delete a chat after its last message**: one school year (365 days) by default; 30 days to two years can be chosen. Old chats are deleted every hour.
- **You can use the assistant too**, on **Assistant** in the administration menu, once the chat is switched on: ask about school settings, classes, reports and module availability, or design a theme. It reads with your administrator permissions; changes (school settings, module availability, saving a theme draft) wait for your **Yes** on a card. Answers are formatted, a .json, .txt or .md file up to 200 KB can be attached, and a theme package in an answer can be downloaded as a file. Enabling a theme stays a step you take yourself on **Themes**.
- You see only how many chats there are and how many accounts have one. Chats are private: you cannot read them, and they are not in the school's full export (they are in backups). Each teacher can download their own. Erasing a student also removes their name from stored chats. The chats of a deactivated teacher are deleted 30 days after the deactivation (activating the account again before then keeps them).

![Admin → Assistant with a formatted answer: a heading, a numbered list and a table](../img/en/admin-assistant.png)

## Weather

**School settings** → **Weather on the classroom screen**: **Show the weather**, a **Place name** (for you) and the **Latitude** and **Longitude**. Only these coordinates are sent to the free Open-Meteo service (no key, no school or student data). The server needs internet access to api.open-meteo.com; without it, the weather simply does not appear.

## Import students

**Import students** fills the classes of the school year before teachers start. The table **Classes of the school year** shows every class of an open school year with its number of students; a class without students says **Empty**, and the line above the table says how many classes are still empty.

1. Press **Import into …** next to a class (or choose it in **Import into class**).
2. Choose the e-Okul file (Excel, CSV, Word, PDF or a photo of a typed list) and press **Read file**, or paste the list and press **Preview**. Everything is read on this server; photos go through text recognition on the server too.
3. Check the preview exactly as a teacher does (Teacher guide, "Importing a student list"): the columns, the flagged rows and the students who may already exist. Then confirm.
4. The class count goes up. Do the next class.

**A list with several classes** (for example one e-Okul export of the whole school with a class column): turn on **This list has several classes** before you read it. **Classes in this list** then shows every class of the file in one preview: how it is written in the list (3/A, 3-A, 3 A and "3. Sınıf / A Şubesi" count as the same class), how many rows it has, and which class it was recognised as. A class the school does not have is marked **No class with this name**: choose a class for it under **Import into**, or leave **Skip these rows**. When two open school years both have a class with that name, it is marked **Several classes have this name: choose one**, and **Import into** offers those classes first with their school year. A child listed under two classes of the file is marked **also listed under another class**: in the class preview, the first copy needs your choice and later copies are skipped. A list can have up to 5000 rows (each class at most 2000); a longer list is refused, so save it as smaller files (for example one per grade). Press **Make previews for N classes**; then **Check each class** lists one preview per class. Check and confirm each class as above; each one has its own report, its own line in the history and its own **Undo import**. With the switch off, a file is read into one class as before and rows of other classes are marked **Listed in another class** and skipped.

**Web-page .xls files**: some school systems save a list as a web page with a .xls name. It is read like a workbook (only the text of its table; nothing in the page is opened or run), and the preview says so. Other files that are not real workbooks are still refused.

The history below lists **All imports in the school** with who made each one. **Undo import** removes what an import added, as for teachers. Teachers do not see the imports an administrator made and cannot undo them; they simply find the students in their class. Every import and undo is in the audit log under your name.

## Students

![Students](../img/en/admin-students.png)

**Students** lists every student of the school: **Search by name or number**, filter by class, **Include deactivated students**.

- **Add student**.
- **Move students**: tick students and **Move selected**, choose the class and an optional **Date of the move** (empty = today; a future date keeps them in their class until then). Their history moves with them.
- **History**: which classes the student was in and why (added, imported, moved, promoted).
- **Deactivate**: the student disappears from class lists; all records stay and they can be reactivated. Their personal link stops working.
- **Delete permanently**: only for a deactivated student. Class Compass shows what will be deleted (records, files and photos, history entries naming the student). This cannot be undone, and backups made before today still contain the student until they expire. Class counter and assistant totals stay correct without the name, but the student's attendance, homework marks and Super Speakers points are removed, so reports and the points history no longer count them. Free text that teachers typed elsewhere and that names the student (for example a lesson reflection) is not changed. Only a note "a student was deleted" (without a name) stays in the audit log.
- **Link**: the student's personal link (copy, print) and the **Emergency** revoke or replace (see the Teacher guide, "Student links"). For a deactivated student the link does not work: no QR code or address is shown, **Reactivate the student** is offered, and the emergency action only revokes.

## Reports and audit log

**Reports**: the **School-wide usage** report (counts per class, subject and teacher, no student data) and every class and subject report. Teachers' own lesson reflection notes are not shown to administrators. Every table has a **CSV** download and every download is recorded.

**Audit log**: who changed what and when, in words (for example "Invite link made", record type "Account"). Filter by **Record type** and **Action** from the lists. Passwords, PINs and secret selections are never shown there.

## Exports

**Maintenance** → **Exports**:

- **Full school export**: a ZIP file with one spreadsheet (CSV) per table, optionally the uploaded files (**Include uploaded files**), and a manifest. Type `EXPORT` to prepare it. It contains every student's data **and the teachers' private notes**: keep it safe and share it only as the school's data protection rules allow. Never included: passwords, PINs, sign-in data, student link codes, pairing codes and Secret Students who were never revealed.
- **One student’s data (KVKK request)**: choose the student and **Prepare export**. Everything recorded about that student, with their files. Private teacher notes stay with their author; the export says how many exist.

An export can be downloaded **once**, within one hour, only by you; then it is deleted. Preparing and downloading are recorded in the audit log.

## Backups and restore

![Maintenance](../img/en/admin-maintenance.png)

**Maintenance** → **Backups** shows the **Last local backup**, **Last off-site backup**, **Last verification** and **Last restore**, disk usage, the data size, the app version and the database level (**Up to date**, or how many updates wait for a restart; **Technical details** shows the internal name for the IT person), and the list of local backups. Warnings appear here when the last backup failed, when there is no recent off-site copy, when database updates are waiting for a restart, or when email-link accounts cannot sign in.

**Back up now** and **Verify the latest backup** ask for your PIN and are recorded. Set the PIN once in **Profile and PIN** (your current password, then 4–8 digits); without one, the button explains this and links there. The scheduled backups on the server do not depend on these buttons.

Backups are made automatically on the server (hourly local copies and a nightly off-site copy, as set up by the IT person). **Restoring a backup is done on the server, not in the browser**: the app must be stopped first. The step-by-step procedure, the off-site copies and the restore drill are in `docs/OPERATIONS.md` ("Backups", "Restore").

## Maintenance page in short

- **Backups**: status, warnings, **Back up now**, **Verify the latest backup**, the backup list.
- **Exports**: full school export and one student's data.
- **New school year**: the rollover.
- **Classroom screens**: the last screen each teacher's classroom board was opened on (below).

## Classroom screens

**Maintenance** → **Classroom screens** lists, for each teacher, the last screen their classroom board was opened on: when, the window and screen size, the pixel ratio, the browser and system (for example "Chrome 142 · Windows"), whether the screen is touch, whether the board was in full screen (teachers can turn full screen during lessons off for themselves; "Not recorded" for screens seen before this was recorded), the teacher's text size and board settings, and up to five recent sizes (so different classrooms show up). It helps the school plan the classroom displays without visiting every room.

**What is recorded and why.** Each time the classroom board opens (and at most once a minute when the window is resized or the board enters or leaves full screen) the board sends only these screen facts. Nothing about students, no full browser identification string, no address, nothing typed. Only the newest value and the last five sizes are kept per teacher, and only administrators can see them. They are part of the full school export (as account settings). The feature is a separate module that can be removed later; its data then goes with one database command (`docs/DECISIONS.md`, D-165).

## Getting help

**Help** in the top bar opens these guides. Teachers have the [Teacher guide](teacher.md); the [Super Speakers guide](super-speakers.md) covers the school-wide points board.

**The short tour.** A new administrator account is asked once, on the **Administration** page: **New here? See the main places in one minute.** **Show me** points at **School years and terms**, **Add classroom**, **Add a teacher account**, **Teaching assignments**, **Import students** and **Help**, one after another; you can press the button it points at and come back, and the tour goes on. **Skip the tour** or the Esc key ends it. To see it again, open **Help** and press **Show the tour** under the guide's title. Teachers you add get their own short tour on the teacher menu, and a child gets one on the first visit to their page. Accounts from before the tour are not asked. If you open a child's page yourself first, even to test the card, the child is not asked afterwards; they can still start the tour from **Help** on their page.
