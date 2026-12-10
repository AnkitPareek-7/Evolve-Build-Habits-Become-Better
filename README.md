# Evolve: Build Habits. Become Better. 

Evolve is a simple habit tracker that runs right in your browser. Tick off your habits each day, plan your to-dos, and watch your progress grow in colourful charts.

**Live demo:** https://ankitpareek-7.github.io/Evolve-Build-Habits-Become-Better/

No sign-up, no install, no server. Open the link and start tracking.

---

## What you can do

### Daily To-Do List
- Add tasks for today and tick them off as you go.
- A progress bar shows how much of the day's list is done.
- Go back to earlier days to see what you completed.
- Removed a task by mistake? Press **Undo**.

### To-Do Stats
The to-do card has two sections: a smaller one for the day's list, and a bigger one that tracks your tasks over time.

| Stat | What it tells you |
|---|---|
| **Last recorded day** | The latest day you added tasks, and how many of them you ticked. |
| **Monthly completion** | Ticked tasks ÷ recorded tasks for the month. |
| **Tasks this month / this week** | How many tasks you have recorded so far. |
| **Weekly completion** | One bar per week of the month (Week 1 = days 1–7, like the habit charts), with its rate and task count. |

Days with no tasks are not counted, so a day off never lowers your score. Use **Prev** and **Next** in the stats to look at earlier months.

### Habit Tracker
- Add habits and choose how often you want to do each one, from **everyday** to **once a week**.
- A monthly grid shows every day. Tick a box when you've done the habit.
- Browse past and future months with **Prev** and **Next**.
- Rename, change the goal, or delete a habit at any time (deleting can be undone too).

### Progress Charts
| Chart | What it tells you |
|---|---|
| **Weekly Progress** | How well you did this week compared with your goal. Use the arrows to check other weeks. |
| **Monthly Progress** | How much of your goal you hit across the whole month. |
| **Consistency** | How steady you've been since you started the habit. |
| **Your Target Progress** | How much you did over the last number of days you choose (21 by default). Type a number, press **Go**, and each habit gets its own bar. |

### Target progress, in plain numbers
- Pick any number of days from 1 to 365, for example 21.
- Each habit's bar is **ticked days ÷ days scheduled** in your last 21 days, ending today.
- Example: an everyday habit ticked on 18 of the last 21 days scores 18 ÷ 21 = **85.7%**.
- Rest days (days you didn't schedule the habit) are not counted, so a "3× a week" habit isn't punished for its days off.
- Days before you started tracking count as not done, so a new habit shows how far along it is towards the target.

### Three themes
Switch between **Zestia** (dark and neon), **Azura** (light blue) and **Galaxia** (cosmic purple) with the theme switch at the top.

### Nice little touches
- Checkboxes pop and sparkle when you complete something.
- Bars grow smoothly and glow when your progress goes up.
- Works with the keyboard, with a clear focus outline.
- Respects your device's "reduce motion" setting (you still get a gentle glow, just no big movement).
- Works across browser tabs. Change something in one tab and the other updates.

---

## Where is my data saved?

Everything is stored **in your own browser** (using `localStorage`). Nothing is sent anywhere.

That also means:
- Your data stays on the device and browser you used.
- Clearing your browser data will erase your habits and tasks.
- If the saved data ever gets damaged, Evolve keeps whatever is still good, repairs the rest, and stores a backup copy of the original.

---

## Run it on your own computer

Evolve is plain HTML, CSS and JavaScript, with nothing to install or build. It uses JavaScript modules, so open it through a small local server instead of double-clicking `index.html`.

1. Download or clone this repository:
   ```bash
   git clone https://github.com/AnkitPareek-7/Evolve-Track-Your-Journey-To-Better-Self-Habit-Tracker.git
   cd Evolve-Track-Your-Journey-To-Better-Self-Habit-Tracker
   ```
2. Start a local server. Any one of these works:
   ```bash
   # Python
   python -m http.server 8000

   # or Node
   npx serve
   ```
   You can also use the **Live Server** extension in VS Code.
3. Open `http://localhost:8000` in your browser.

---

## Project structure

```
index.html            The page
src/
  js/
    main.js           Starts everything, handles midnight rollover and multi-tab sync
    config.js         Shared settings, helpers and safe storage functions
    habits.js         Habit grid, charts, target progress, edit and delete
    todos.js          Daily to-do list and its stats section
    todo-stats.js     To-do statistics (plain functions, easy to test)
    theme.js          Theme switching
    effects.js        Undo message and celebration animations
  styles/
    themes.css        Colours for the three themes
    base.css          Page layout, title card, buttons and inputs
    components.css    Grid, charts, to-do list, dialog and animations
```

---

## Built with

- HTML, CSS and vanilla JavaScript (no frameworks, no dependencies)
- Google Fonts: Montserrat and Space Grotesk

---

## Author

Made by [Ankit Pareek](https://github.com/AnkitPareek-7). If you like the project, a star on the repo is always appreciated.

Ideas or bugs? Open an issue and let me know.