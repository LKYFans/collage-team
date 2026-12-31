# Team evaluation

An instructor makes a team evaluation in two steps, a title and then a form that is already filled in with five categories and four questions, and `Finish` puts it in front of the class. Each student rates everyone on their team, themselves included, on one grid: people down the side, categories across the top, 1 to 5 in each cell. Then they answer the written questions and submit, once. The instructor sees who has submitted and what everyone was given, sends the grades to the gradebook, and releases the results. Until then a student sees no scores.

## Sub-features

- `team-evaluation-make` the builder with its defaults, and `Finish`.
- `team-evaluation-rate` the grid, saved as they go, kept over a reload; `Submit` with something missing names who is left and goes to the first cell missed; read only once submitted.
- `team-evaluation-results` the instructor's cards and each student's page, `Send to gradebook`, `Release results`, and what the student then sees.

Journey for all three: `ck drive team-evaluation`.

## How to get to it (user POV)

- Instructor: `Activities`, `Activity` in a week, `Team evaluation`. Afterwards, its row under the week.
- Student: its row under `Assignments`, `Team evaluation <title> …`.

## Driving it with ck

Preconditions:

- An instructor, a class with teams, a week, and students signed up with the class code, as in the journey.

- **Make it.** `f.getByRole("menuitem", { name: /^Team evaluation/ }).click()`, fill `Activity title`, `Continue`, `Finish`. The page says `Published` and `0 of 4 submitted`.
- **Rate.** A cell is a radiogroup named by category and person: `s.getByRole("radiogroup", { name: "Contribution: Bo Diaz" }).getByRole("radio", { name: /^4:/ }).click()`. The student's own row is `Contribution: yourself`. `Saved` shows about a second after the last press.
- **Written answers.** `Written answers`, then the text boxes in the section headed `About Bo Diaz`, `Reflection` or `To your instructor`.
- **Submit.** `Submit`, then `Submit` in the alertdialog. With something missing the dialog reads `Not finished yet` and offers `Go to Cy Young`, which puts the focus on the first cell missed.
- **Results.** `View results` appears once somebody has submitted. A name opens that student's page: one column per teammate, and `Total`. `Release results` turns into `Hide results`.
- **What the student sees.** A region per category, named `Contribution: you 3, teammates’ average 5.0`, then `Comments` with no names on them.

## Gotchas

- On a phone, and where the columns don't fit, the grid is one card per person. The radiogroups keep their names, so the same locators work at every width.
- Press the radio, not its number: the radio covers the number.
- Only people who submitted count in an average, and nobody's rating of themselves does.
- The first save fixes the teams for that evaluation. Move people first.
- The note to the instructor is copied without a name when the student submits, so it can't be shown back to them: it reads `Sent anonymously`.
