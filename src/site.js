"use strict";

// Movement for the home page. Without this script the page still shows everything.

const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
document.documentElement.classList.add("js");


// ---------- Timeline ----------
// The oldest entry fades in at the top. Then the list moves down by one entry, and the next one
// fades in above it, until the newest is on top. A promotion does the same within its line: the earlier title
// moves aside and shrinks, and the new one fades in where it stood.

// It starts at --timeline-start, see the sequence in opening.css. All other times are in milliseconds.
const PAUSE = 2800;          // from one change to the next: raise it for more time to read
const PROMOTION_PAUSE = 4300;   // the same, before a promotion
const PUSH = 750;
const FADE = 900;

function playTimeline(list) {
  // Runs on the clock of the CSS animations, so both stay in step.
  const clock = document.querySelector(".subtitle").getAnimations()[0];
  let movements = [];

  function play(element, frames, delay, duration = FADE) {
    movements.push(element.animate(frames, { delay, duration, easing: "ease", fill: "backwards" }));
  }

  function playPromotion(entry, current, time) {
    const [earlier, before, after] =
      [".earlier", ".before", ".after"].map((name) => entry.querySelector(name));
    const style = getComputedStyle;
    const aside = current.getBoundingClientRect().left - earlier.getBoundingClientRect().left;
    const larger = parseFloat(style(current).fontSize) / parseFloat(style(earlier).fontSize);

    play(earlier, {
      transform: [`translateX(${aside}px) scale(${larger})`, "none"],
      color: [style(current.firstChild).color, style(earlier).color],
    }, time, PUSH);
    play(before, { opacity: [1, 0], visibility: ["visible", "visible"] }, time, PUSH);
    play(current, { opacity: [0, 1] }, time + PUSH);
    play(after, { opacity: [0, 1] }, time + PUSH);
  }

  function start() {
    movements.forEach((movement) => movement.cancel());
    movements = [];

    const top = list.getBoundingClientRect().top;
    const places = [];                                  // when the list moves, and how far up it is then
    let time = parseFloat(getComputedStyle(list).getPropertyValue("--timeline-start")) * 1000;

    for (const entry of [...list.children].reverse()) {
      const place = `translateY(${top - entry.getBoundingClientRect().top}px)`;
      const push = places.length ? PUSH : 0;
      places.push({ time, place });
      play(entry, { opacity: [0, 1] }, time + push);

      const current = entry.querySelector(".current");
      if (current) {
        time += push + PROMOTION_PAUSE;
        playPromotion(entry, current, time);
        time += PUSH;
      }
      time += PAUSE;
    }

    // On an upright phone the texts below wait for this.
    document.getElementById("home").style.setProperty("--timeline-end", `${places.at(-1).time + PUSH + FADE}ms`);

    const duration = places.at(-1).time + PUSH;
    const steps = [{ offset: 0, transform: places[0].place }];
    places.slice(1).forEach(({ time, place }, i) => {
      steps.push({ offset: time / duration, transform: places[i].place, easing: "cubic-bezier(.45, 0, .2, 1)" });
      steps.push({ offset: (time + PUSH) / duration, transform: place });
    });
    movements.push(list.animate(steps, { duration, fill: "backwards" }));

    if (clock?.startTime != null) movements.forEach((movement) => { movement.startTime = clock.startTime; });
    Promise.all(movements.map((movement) => movement.finished))
      .then(() => removeEventListener("resize", start), () => {});      // cancelled: a new start took over
  }

  start();
  clock?.ready.then(start);
  document.fonts.ready.then(start);      // the real font changes the height of the lines
  addEventListener("resize", start);
}

const timeline = document.querySelector(".timeline");
if (timeline && !calm) playTimeline(timeline);

// Someone who scrolls down early finds the texts below the divider already there.
addEventListener("scroll", () => {
  document.documentElement.classList.add("scrolled");
}, { once: true, passive: true });


// ---------- Cards ----------
// They turn over on hover with a mouse, on a tap, and on Enter or Space.

for (const card of document.querySelectorAll(".card")) {
  let lastTurn = 0;

  function turn() {
    card.setAttribute("aria-expanded", card.classList.toggle("turned"));
    lastTurn = Date.now();
  }

  card.addEventListener("pointerenter", (event) => {
    if (event.pointerType === "mouse" && Date.now() - lastTurn > 1000) turn();
  });
  card.addEventListener("click", (event) => {
    if (event.pointerType !== "mouse") turn();
  });
  card.addEventListener("keydown", (event) => {
    if (event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();
    turn();
  });
  card.addEventListener("pointermove", (event) => {
    const box = card.getBoundingClientRect();
    card.style.setProperty("--pointer-x", `${event.clientX - box.left}px`);
    card.style.setProperty("--pointer-y", `${event.clientY - box.top}px`);
  });
}


// ---------- Accordions ----------
// Each one gets the height of its tallest state up front, so nothing below it ever moves.

function reserveHeight(accordion) {
  const entries = [...accordion.querySelectorAll("details")];
  const rows = entries.map((entry) => entry.querySelector("summary").offsetHeight + 1);   // 1 for the line below
  const texts = entries.map((entry) => {
    const copy = entry.querySelector(".fold").cloneNode(true);       // a closed entry has no height to read
    accordion.append(copy);
    const height = copy.offsetHeight;
    copy.remove();
    return height;
  });
  const allClosed = rows.reduce((sum, row) => sum + row, 0);
  const oneOpen = rows.map((row, i) => row + texts[i] + entries.length - 1);

  entries.forEach((entry, i) => entry.style.setProperty("--row", `${rows[i]}px`));
  const tallest = Math.max(allClosed, ...oneOpen) + 1;               // 1 spare, for rounding
  accordion.style.minHeight = `${accordion.querySelector("h2").offsetHeight + tallest}px`;
}

for (const accordion of document.querySelectorAll(".accordion")) {
  reserveHeight(accordion);
  document.fonts.ready.then(() => reserveHeight(accordion));
  addEventListener("resize", () => reserveHeight(accordion));

  const entries = [...accordion.querySelectorAll("details")];
  let movements = [];

  // Opens or closes one entry while the others make room. All of it runs on one clock,
  // also when someone clicks again halfway, so the heights always add up.
  function toggle(entry) {
    const others = entries.filter((other) => other !== entry);
    const fold = entry.querySelector(".fold");
    const height = (element) => element.getBoundingClientRect().height;

    const opening = !entry.open || entry.classList.contains("closing");
    const foldFrom = entry.open ? height(fold) : 0;
    const othersFrom = others.map(height);

    movements.forEach((movement) => movement.cancel());
    others.forEach((other) => other.classList.remove("closing"));
    entry.open = true;
    entry.classList.toggle("closing", !opening);

    const timing = { duration: 550, easing: "cubic-bezier(.65, 0, .35, 1)" };
    const unfold = fold.animate({
      height: [`${foldFrom}px`, `${opening ? fold.scrollHeight : 0}px`],
      opacity: opening ? [.2, 1] : [1, 0],
    }, timing);
    movements = [unfold, ...others.map((other, i) => other.animate({
      maxHeight: [`${othersFrom[i]}px`, opening ? "0px" : other.style.getPropertyValue("--row")],
    }, timing))];

    unfold.onfinish = () => {
      if (opening) return;
      entry.open = false;
      entry.classList.remove("closing");
    };
  }

  for (const entry of entries) {
    entry.querySelector("summary").addEventListener("click", (event) => {
      if (calm) return;
      event.preventDefault();
      toggle(entry);
    });
  }
}


// ---------- Blocks that rise into place, once, when they come into view ----------

const onSight = new IntersectionObserver((changes) => {
  for (const { isIntersecting, target } of changes) {
    if (!isIntersecting) continue;
    target.classList.add("seen");
    onSight.unobserve(target);
  }
}, { rootMargin: "0px 0px -8% 0px" });

function riseOnSight(block) {
  if (block.getBoundingClientRect().top < innerHeight) return;
  if (block.classList.contains("card")) {      // a card has a movement of its own, so a box around it rises
    const slot = document.createElement("div");
    slot.className = "card-slot";
    block.replaceWith(slot);
    slot.append(block);
    block = slot;
  }
  block.classList.add("rise");
  onSight.observe(block);
}

if (!calm) document.querySelectorAll(".intro > *, .card, .accordion, .document-link, .profiles").forEach(riseOnSight);


// ---------- Menu: underline the section in view ----------

const sections = [...document.querySelectorAll('.menu a[href^="/#"]')]
  .map((link) => ({ link, section: document.querySelector(link.hash) }))
  .filter(({ section }) => section);

function underlineCurrent() {
  const reached = sections.filter(({ section }) => section.getBoundingClientRect().top <= 80);
  const current = reached.at(-1) ?? sections[0];
  for (const entry of sections) entry.link.classList.toggle("active", entry === current);
}

if (sections.length) {
  addEventListener("scroll", underlineCurrent, { passive: true });
  underlineCurrent();
}
