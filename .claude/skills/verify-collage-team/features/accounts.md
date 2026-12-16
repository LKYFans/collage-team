# Accounts

A person signs up as either someone with a class code or someone teaching a course, signs in and out with email and password, and is told plainly when the password is wrong. Every account sees only its own courses; a second account is how you get a clean workspace.

## Sub-features

- `signup-teach` creates a teaching account; it lands on `Before we set up a course`.
- `signup-join` creates a student account, with or without a class code.
- `signin` signs an existing account in.
- `signin-wrong` refuses a wrong password with a message.
- `signout` returns to the sign-in screen.
- `wrong-side` lets a teaching account join with a code instead, and a student account switch to teaching.
- `reset-request` sends a password reset link.

## How to get to it (user POV)

- `http://localhost:5181/` forwards to `/ck`, which shows `Sign in` when signed out.
- `Create one` (after `No account yet?`) switches the form to `Create an account`; `Sign in` (after `Already have one?`) switches back.
- `Forgot your password?` switches it to `Reset your password`.
- `Sign out` is at the bottom of the sidebar in both apps, and on the join and choose-a-side screens.

## Driving it with ck

Preconditions:

- `ck doctor` passes.

- **Sign up, teaching.** `signUp(p, { side: "teach", name: "Verify Faculty", address })`. The form's buttons are `I have a class code` and `I’m teaching a course`, then textboxes `Your name`, `Email`, `Password Show password`, then `Create account`. Result: `Before we set up a course`, a `Class code` textbox, `Join course` (disabled while empty), `Set up my course`, `Sign out`.
- **Sign up, student, no code.** `signUp(p, { side: "join", name: "Solo Student", address })`. Result: `Join your course`, `You’re signed in as <address>`, `Class code`, `Join course` (disabled), `Check again`, `I’m teaching a course, not taking one`, `Sign out`.
- **Sign out.** `p.getByRole("button", { name: "Sign out" }).first().click()`. The `Sign in` form returns with `Email`, `Password Show password`, `Forgot your password?`, `Sign in`, `Create one`.
- **Wrong password.** Fill `Email` (`{ exact: true }`) with the address and `{ name: /^Password/ }` with `wrong-password`, press `Sign in` (`{ exact: true }`). The form stays and shows `That email and password don't match an account.` The browser console logs one 400 from auth: expected.
- **Sign in.** `signIn(p, address)`. The account lands where it left off (the join screen for a student with no course; the faculty app for an instructor).
- **Wrong side, teacher who is really a student.** On `Before we set up a course`, fill `Class code` and press `Join course`: the account becomes a student on that course.
- **Wrong side, student who is really teaching.** On `Join your course`, press `I’m teaching a course, not taking one`: the faculty app opens for this visit.
- **Reset request.** `Forgot your password?`, fill `Email`, press `Send reset link`. The notice begins `If that address has an account, a reset link is on its way to it.`

## Gotchas

- Sign-up with an address that already exists returns no error from auth; the form says `That email already has an account — sign in instead.` and switches to sign-in.
- The reset email is not deliverable locally: `scripts/local-db.sh` starts Supabase without mailpit, so the link cannot be followed. Only the notice is verifiable; following a recovery link needs a stack with mail.
- Email confirmation is off locally, so `Account created. Check your email…` never appears here, though it does on a project with confirmation on.
- The `Password` textbox's accessible name includes its reveal button: `Password Show password`.
- `wrong-side` for a student only routes for that visit; the next sign-in lands in the student app again. That is the app's documented behaviour (`app/ck/page.tsx`), not a bug.
