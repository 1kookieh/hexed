/** Tabs, videos and the tilt of the mask. Without this file the page still shows everything. */
document.documentElement.classList.add("js");

const calm = matchMedia("(prefers-reduced-motion: reduce)");
const tabs = [...document.querySelectorAll('[role="tab"]')];
const panels = tabs.map((tab) => document.getElementById(tab.getAttribute("aria-controls")));
/** The person's own choice wins over the scroll. Null until they press the button. */
let wanted = null;
let isSeen = false;

/** Plays the open video when it is on the screen, and stops the others. */
function sync() {
  for (const panel of panels) {
    const video = panel.querySelector("video");
    if (!panel.hidden && isSeen && (wanted ?? !calm.matches)) video.play().catch(() => {});
    else video.pause();
  }
}

function select(index, focus) {
  tabs.forEach((tab, at) => {
    tab.setAttribute("aria-selected", String(at === index));
    tab.tabIndex = at === index ? 0 : -1;
    panels[at].hidden = at !== index;
  });
  panels[index].querySelector("video").currentTime = 0;
  if (focus) tabs[index].focus();
  sync();
}

tabs.forEach((tab, index) => {
  tab.addEventListener("click", () => select(index));
  tab.addEventListener("keydown", (event) => {
    const next = {
      ArrowRight: index + 1,
      ArrowDown: index + 1,
      ArrowLeft: index - 1,
      ArrowUp: index - 1,
      Home: 0,
      End: tabs.length - 1,
    }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    select((next + tabs.length) % tabs.length, true);
  });
});

for (const panel of panels) {
  const video = panel.querySelector("video");
  const button = panel.querySelector(".play");
  video.controls = false;
  const show = () => (button.textContent = video.paused ? button.dataset.play : button.dataset.pause);
  video.addEventListener("play", show);
  video.addEventListener("pause", show);
  button.addEventListener("click", () => {
    wanted = video.paused;
    if (wanted) video.play().catch(() => {});
    else video.pause();
  });
  show();
}

select(0);
calm.addEventListener("change", sync);
new IntersectionObserver(
  ([entry]) => {
    isSeen = entry.isIntersecting;
    sync();
  },
  { threshold: 0.35 },
).observe(document.querySelector(".app .window"));

/** The button of the video with voice. The controls of the browser come back with the click, also when the file fails. */
const film = document.querySelector(".film video");
const cover = (on) => {
  film.controls = !on;
  film.parentElement.classList.toggle("covered", on);
};
const start = (event) => {
  // The address of the link would take the focus away from the video. The focus itself brings the video into sight.
  event.preventDefault();
  cover(false);
  film.focus();
  film.play().catch(() => {});
};
document.querySelector(".start").addEventListener("click", start);
// Without this file, the link only goes to the video.
document.querySelector('.hero a[href="#tour"]').addEventListener("click", start);
cover(true);

/** The menu of languages. The choice is kept, so the page does not follow the browser against it. */
const pick = document.querySelector(".pick");
pick.addEventListener("click", ({ target }) => {
  const link = target.closest("a");
  if (!link) return;
  try {
    localStorage.setItem("language", link.pathname.split("/")[1] || "en");
  } catch {
    // Without storage the link still opens the page.
  }
});
document.addEventListener("click", ({ target }) => {
  if (!pick.contains(target)) pick.open = false;
});
document.addEventListener("keydown", ({ key }) => {
  if (key !== "Escape" || !pick.open) return;
  pick.open = false;
  pick.querySelector("summary").focus();
});

/** The menu of the sections, on a narrow screen. The browser opens it, and closes it outside and with Escape. */
const sections = document.getElementById("sections");
const closeSections = () => sections.hidePopover?.();
sections.addEventListener("click", ({ target }) => target.closest("a") && closeSections());
matchMedia("(max-width: 1180px)").addEventListener("change", closeSections);
// With the keyboard, a menu that stays open would cover the link that has the focus.
document.addEventListener("focusin", ({ target }) => {
  if (!sections.contains(target) && !target.closest(".menu")) closeSections();
  if (!pick.contains(target)) pick.open = false;
});

/** The download starts by itself. The page goes on to the steps, and to the warning that Windows may show. */
for (const link of document.querySelectorAll('.bar a[href$=".exe"], .hero a[href$=".exe"]')) {
  link.addEventListener("click", () => setTimeout(() => document.getElementById("install").scrollIntoView(), 700));
}

/** The mask looks at the pointer. */
if (matchMedia("(hover: hover) and (pointer: fine)").matches) {
  const hero = document.querySelector(".hero");
  const mask = document.querySelector(".mask");
  mask.style.transition = "transform 500ms cubic-bezier(0.16, 1, 0.3, 1)";
  hero.addEventListener("pointermove", ({ clientX, clientY }) => {
    if (calm.matches) return;
    const x = clientX / innerWidth - 0.5;
    const y = clientY / innerHeight - 0.5;
    mask.style.transform = `perspective(900px) rotateY(${x * 26}deg) rotateX(${y * -18}deg)`;
  });
  hero.addEventListener("pointerleave", () => (mask.style.transform = ""));
}
