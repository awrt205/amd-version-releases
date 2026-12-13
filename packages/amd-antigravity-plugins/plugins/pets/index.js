/*__AMD_UNIFIED_PETS_1_7_0__*/
// AMD+ Pets V1.0.0 — Nhân viên Trợ lý AI (Gundam RX-Zero + 11 Thú cưng):
// Chạy xoay đúng hướng, Ngồi bấm máy tính khi sửa code, Đọc hết mọi nội dung Antigravity (có icon tắt nhanh trên HUD),
// Hiệu ứng Tuyệt kỹ Toàn màn hình 12 nhân vật & HUD đọc liên tục Antigravity RPC.
// Pets — the Codex desktop pet, rebuilt for Antigravity.
//
// Codex's pet is not a decoration inside its window. It stands on the desktop,
// in a transparent always-on-top window of its own, and it reports: a coloured
// indicator at its top-right, and a stack of cards naming every thread that is
// running, waiting, blocked, or has something unread. That is the whole feature,
// and all four parts of it are here.
//
// HOW IT IS PUT TOGETHER. The file has two halves.
//
//   petSurface() is the pet. It is one self-contained function that draws into
//   whatever document it finds itself in and talks to the outside world through
//   exactly one message channel. It is called twice from the same text: once
//   here in Antigravity's window, and once — after being turned into a string by
//   plugin.overlay and re-evaluated on the other side — inside the transparent
//   desktop window. That is why it closes over nothing at all. The two pets are
//   not two implementations that agree; they are one implementation run twice.
//
//   The sensor is everything after it. Codex reads its own notification tray;
//   Antigravity has no tray, so the same activity entries are built by reading
//   its sidebar. A read of the live conversation store also keeps work visible
//   when rows are filtered or virtualised. Notification priority, timing, and
//   geometry follow the Codex reference; working loops while any agent is active.
//
// Copy this folder into %APPDATA%\BetterGravity\plugins\ and turn on developer
// mode to run it.

/* ═══ PART ONE — the pet ═══════════════════════════════════════════════════ */

/**
 * The pet, its indicator, and its activity stack.
 *
 * Nothing outside this function is in scope: it is stringified and re-evaluated
 * in another renderer, where the only things that exist are the document, the
 * `host` it is handed, and the JSON in `data`. Adding a reference to anything
 * above this line breaks the desktop half and nothing else, which is the kind of
 * bug that takes an afternoon — so everything the pet needs lives inside.
 *
 * @param {object} host the overlay API, or the page's stand-in for it
 * @param {object} data configuration, serialised across
 */
function petSurface(host, data) {
  /* ── The sheet ──────────────────────────────────────────────────────────
   *
   * codex-pet-assets: the v2 sheet. Nine animation rows, then two rows holding
   * the sixteen directions the pet can look in.
   */

  const SHEET = {
    columns: 8,
    rows: 11,
    cellWidth: 192,
    cellHeight: 208
  };

  /* ── The frame table ────────────────────────────────────────────────────
   *
   * Timing is per frame rather than a fixed rate, and every row holds its last
   * frame roughly twice as long, which is what stops a loop from feeling like a
   * metronome.
   */

  /** One row of the sheet as a run of frames. */
  const row = (rowIndex, count, ms, lastMs) =>
    Array.from({ length: count }, (_unused, columnIndex) => ({
      rowIndex,
      columnIndex,
      frameDurationMs: columnIndex === count - 1 ? lastMs : ms
    }));

  // Idle is the only row whose frames are all timed by hand: a long settle, two
  // quick frames, two medium, then a long hold. It is the breathing loop, so it
  // gets the attention.
  const IDLE_FRAMES = [
    { rowIndex: 0, columnIndex: 0, frameDurationMs: 280 },
    { rowIndex: 0, columnIndex: 1, frameDurationMs: 110 },
    { rowIndex: 0, columnIndex: 2, frameDurationMs: 110 },
    { rowIndex: 0, columnIndex: 3, frameDurationMs: 140 },
    { rowIndex: 0, columnIndex: 4, frameDurationMs: 140 },
    { rowIndex: 0, columnIndex: 5, frameDurationMs: 320 }
  ];

  // Those durations are for a deliberate idle beat; the resting loop runs six
  // times slower. Codex applies this unconditionally, so idle at rest is always
  // the slow version.
  const IDLE_MULTIPLIER = 6;
  const IDLE = IDLE_FRAMES.map((frame) => ({
    ...frame,
    frameDurationMs: frame.frameDurationMs * IDLE_MULTIPLIER
  }));

  /** Every state the pet has, in Codex's own row order. */
  const STATES = {
    idle: IDLE_FRAMES,
    "running-right": row(1, 8, 120, 220),
    "running-left": row(2, 8, 120, 220),
    waving: row(3, 4, 140, 280),
    jumping: row(4, 5, 140, 280),
    failed: row(5, 8, 140, 240),
    waiting: row(6, 6, 150, 260),
    running: row(7, 6, 120, 220),
    review: row(8, 6, 150, 280)
  };

  /* ── Sequencing ─────────────────────────────────────────────────────────
   *
   * Idle loops forever. Reactions use Codex's three bursts and slow idle tail.
   * Working keeps its own row looping until the last active agent stops; an
   * unchanged activity snapshot must not need a hover to restart the animation.
   *
   * Reduced motion is a single frame held still. Not a slower animation: the
   * shipped code returns one frame and no loop, so the pet becomes a picture.
   */
  function buildSequence(state, reducedMotion) {
    const frames = STATES[state] ?? STATES.idle;
    if (reducedMotion) return { frames: [frames[0]], loopStartIndex: null };
    if (state === "idle") return { frames: IDLE, loopStartIndex: 0 };
    if (state === "running") return { frames, loopStartIndex: 0 };
    const burst = [...frames, ...frames, ...frames];
    return { frames: [...burst, ...IDLE], loopStartIndex: burst.length };
  }

  /*
   * A frame as a background-position.
   *
   * Percentages, not pixels: a percentage background position aligns that point
   * of the image with the same point of the box, so column i of 8 lands exactly
   * at i / 7 of the way across. The whole thing is then resolution-independent
   * and the pet's size is just a width.
   */
  const backgroundPositionFor = (frame) =>
    `${(frame.columnIndex / (SHEET.columns - 1)) * 100}% ${(frame.rowIndex / (SHEET.rows - 1)) * 100}%`;

  /* ── Looking at something ───────────────────────────────────────────────
   *
   * The pet turns its head towards a point, and Codex is particular about which
   * point. frame 3805 is the whole rule:
   *
   *   _t = w?.caretPoint ?? Re
   *
   * `caretPoint` rides on `follow-up-editor-changed` (frame 6653) — the caret in
   * the follow-up reply, sent on every keystroke. `Re` is set from
   * `avatar-overlay-computer-use-cursor-changed` (frame 3722), which is the
   * cursor the *agent* is driving during computer use. Both are null by default
   * (page 2997), and when the point is null so is the look frame: the pet just
   * plays its animation.
   *
   * So Codex's pet does not watch the mouse. It watches you type, and it watches
   * itself work. Antigravity has no computer use, which leaves the caret and
   * nothing else — the pointer is read here for proximity and hit testing, never
   * for a direction to face.
   */

  /** 360 / 16. The last two rows hold sixteen directions, one every 22.5°. */
  const LOOK_SECTOR_DEGREES = 22.5;
  const LOOK_DIRECTIONS = 16;
  /** The first of the two direction rows. */
  const LOOK_FIRST_ROW = 9;
  /** Closer than this to the pet's centre there is no direction to face. */
  const LOOK_DEAD_ZONE_PX = 1;

  /**
   * The direction frame for a cursor at `pointer`, or null when the cursor is on
   * top of the pet's own centre.
   *
   * atan2 is called with the arguments swapped and dy negated so that zero is
   * straight up and the angle grows clockwise, which is the order the sixteen
   * frames are laid out in. Rounding rather than flooring means each frame
   * covers the 22.5° centred on the direction it draws.
   */
  function lookFrameFor(rect, pointer) {
    const dx = pointer.x - (rect.left + rect.width / 2);
    const dy = pointer.y - (rect.top + rect.height / 2);
    if (Math.hypot(dx, dy) <= LOOK_DEAD_ZONE_PX) return null;

    const degrees = (Math.atan2(dx, -dy) * (180 / Math.PI) + 360) % 360;
    const sector = Math.round(degrees / LOOK_SECTOR_DEGREES) % LOOK_DIRECTIONS;

    return {
      rowIndex: LOOK_FIRST_ROW + Math.floor(sector / SHEET.columns),
      columnIndex: sector % SHEET.columns,
      frameDurationMs: 0
    };
  }

  /*
   * Only these three states look up from what they are doing. A pet mid-jump or
   * mid-panic keeps its own head, which is the difference between a pet that is
   * alive and a weather vane.
   */
  const LOOKING_STATES = new Set(["idle", "running", "waving"]);

  /** The properties mi() copies onto its mirror, in its own order. */
  const MIRROR_STYLES = [
    "border",
    "boxSizing",
    "direction",
    "font",
    "letterSpacing",
    "overflowWrap",
    "padding",
    "tabSize",
    "textAlign",
    "textIndent",
    "textTransform",
    "width",
    "wordBreak"
  ];

  /**
   * Where the caret is in a text field, in client coordinates — mi(), frame 3388.
   *
   * A caret has no box of its own, so it is measured by proxy: a hidden div is
   * given the field's own metrics, filled with the text up to the caret, and a
   * zero-width span put on the end of that text. Wherever the span lands is where
   * the caret is. Inputs use `pre`; a textarea mirrors its line wrapping. The far edge of the
   * selection because that is the end the caret sits at — unless the selection was
   * made backwards, in which case it sits at the near one.
   *
   * Codex returns the point relative to the content frame it found by ancestry,
   * and in that frame's *unscaled* units: it divides the whole delta by the zoom
   * and takes the scroll off afterwards. Ours is wanted in client pixels, to sit
   * in the same space as the pet's own box and the cursor. That makes the mirror
   * measurements free — two client rects subtracted are already scaled — and
   * leaves only the scroll offsets needing the factor, because a field reports
   * those in its own local pixels. At zoom 1 the two forms are identical.
   */
  function caretPointOf(field) {
    const rect = field.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0) return null;

    const style = window.getComputedStyle(field);
    const mirror = document.createElement("div");
    for (const property of MIRROR_STYLES) mirror.style[property] = style[property];
    mirror.style.position = "fixed";
    mirror.style.left = "0";
    mirror.style.top = "0";
    mirror.style.visibility = "hidden";
    mirror.style.whiteSpace = field.tagName === "TEXTAREA" ? "pre-wrap" : "pre";
    if (field.tagName === "TEXTAREA") mirror.style.overflowWrap = "break-word";

    const end =
      field.selectionDirection === "backward" ? field.selectionStart : field.selectionEnd;
    mirror.textContent = field.value.slice(0, end ?? field.value.length);

    const tail = document.createElement("span");
    tail.textContent = "​";
    mirror.append(tail);
    document.body.append(mirror);

    const mirrorRect = mirror.getBoundingClientRect();
    const tailRect = tail.getBoundingClientRect();
    mirror.remove();

    const scale = field.offsetWidth === 0 ? 1 : rect.width / field.offsetWidth;
    return {
      x: rect.left + (tailRect.left - mirrorRect.left) - field.scrollLeft * scale,
      y:
        rect.top +
        (tailRect.top - mirrorRect.top + tailRect.height / 2) -
        field.scrollTop * scale
    };
  }

  /* ── Dragging and throwing ──────────────────────────────────────────────
   *
   * avatar-overlay-native-page for the pointer half, main for the momentum half.
   * On the desktop these are screen coordinates, exactly as Codex has them; in
   * the window they are client coordinates. Same arithmetic either way, which is
   * the point of the pet not knowing which document it is in.
   */

  /** Movement before a press counts as a drag rather than a click. */
  const DRAG_THRESHOLD_PX = 4;
  /** Sideways movement before the pet turns and runs that way. */
  const RUN_THRESHOLD_PX = 4;
  /** Only pointer samples from this recently are used to measure a throw. */
  const SAMPLE_WINDOW_MS = 160;
  /** A floor on the measured interval, so a 0 ms gap cannot divide by nothing. */
  const MIN_SAMPLE_DT_MS = 8;
  /** Below this, a release is a let-go rather than a throw. */
  const MIN_THROW_SPEED = 320;
  /** Ceiling on release speed, before the multiplier. */
  const MAX_THROW_SPEED = 1600;
  /** Codex throws at three times the speed the hand was moving. */
  const THROW_MULTIPLIER = 3;

  /** The momentum tick, and the interval the friction figure is expressed per. */
  const TICK_MS = 16;
  /** A tick longer than this is treated as this long — a backgrounded window. */
  const MAX_TICK_DT_MS = 32;
  /** Speed kept per 16 ms. */
  const FRICTION = 0.88;
  /** Speed kept when it bounces off an edge. */
  const RESTITUTION = 0.7;
  /** Below this the throw is over. */
  const STOP_SPEED = 65;
  /** And it is over regardless after this long. */
  const MAX_MOMENTUM_MS = 900;

  // Larger crisp default pet size & broader scaling range
  const MIN_WIDTH_PX = 88;
  const MAX_WIDTH_PX = 300;
  const DEFAULT_WIDTH_PX = 148;

  /* ── What a status looks like ───────────────────────────────────────────
   *
   * rr() in avatar-overlay-native-frame, as a table. It is checked in this order
   * — loading, then warning, danger, success, and info as the fallback — and
   * each level decides four things at once: the colour of the indicator, the
   * glyph on the right of the card, the words used when a thread has none of its
   * own, and which animation the pet plays. The strings are Codex's, verbatim.
   *
   * `label` is deliberately not card text. Kr() (js 2774) only ever puts it in
   * an aria label — what the card shows is the thread's own title. It is kept
   * here because the indicator's tooltip is the one place it is read aloud.
   *
   * `icon` is na()'s switch (js 7282), and `spinner` is the interesting one: it
   * renders nothing at all. A running card's whole status indication is the
   * shimmer over its text, which is why `loading` also collapses the space the
   * text leaves free on the right.
   */
  const LEVELS = {
    running: {
      tone: "info",
      label: "Đang chạy",
      body: "Đang suy luận",
      mascot: "running",
      icon: "spinner",
      loading: true
    },
    waiting: {
      tone: "warning",
      label: "Chờ phản hồi",
      body: "Chờ bạn phản hồi",
      mascot: "waiting",
      icon: "clock",
      loading: false
    },
    failed: {
      tone: "danger",
      label: "Gặp lỗi",
      body: "Đang gặp lỗi",
      mascot: "failed",
      icon: "warning",
      loading: false
    },
    review: {
      tone: "success",
      label: "Sẵn sàng",
      body: "Đã sẵn sàng",
      mascot: "review",
      icon: "check-circle",
      loading: false
    },
    // ar in rr(): the fallback level. Codex gives it the same info tone as
    // running and tells them apart by the pale background it fills; here the
    // indicator is six pixels of colour, so idle gets a tone of its own to be
    // quiet with. Same level, one more name for it.
    idle: {
      tone: "idle",
      label: "Info",
      body: "Info",
      mascot: "idle",
      icon: "clock",
      loading: false
    },
    /*
     * or, the greeting: `{...ar, mascotState: 'waving'}` (frame 1814).
     *
     * The only level rr() reaches before looking at anything else — `kind ===
     * 'first-awake'` is its first line — and the only one that differs from the
     * fallback in a single field. So the greeting is idle's tone, idle's clock and
     * idle's label, with the pet waving over the top of it.
     *
     * `controls` is the one thing a level says here that Codex says per
     * notification: Ti() gives the greeting `controlTarget: null` and
     * `notificationPreferenceId: null`, which takes away reply and stop (`me`,
     * frame 5933), the actions button (`_e`, 5936) and the fade that only exists to
     * clear them (`ke`, 6141). The green tick was never on the table — that one
     * wants a check-circle level. A card with nothing to press.
     */
    greeting: {
      tone: "idle",
      label: "Info",
      body: "Info",
      mascot: "waving",
      icon: "clock",
      loading: false,
      controls: "none"
    }
  };

  /* ── The glyphs ─────────────────────────────────────────────────────────
   *
   * Five icons, as the markup they are in app-initial and native-frame. They are
   * written out rather than drawn because the desktop half has no bundler, no
   * React, and no way to import anything: this function arrives there as text.
   *
   * The paths are verbatim. clock is Xns, warning is HK, the tick is aI, reply
   * is Ln, stop is uX, and the dismiss cross is the one inline in yi().
   */

  const ICON_CLOCK =
    '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">' +
    '<path fill="currentColor" d="M8.00037 4.14209C8.29009 4.14235 8.52478 4.37769 8.52478 4.66748V7.86279C8.52464 8.0901 8.43446 8.30843 8.2738 8.46924L6.70447 10.0386C6.49954 10.2433 6.16728 10.2432 5.96228 10.0386C5.75731 9.8336 5.75742 9.50142 5.96228 9.29639L7.47498 7.78369V4.66748C7.47498 4.37753 7.71042 4.14209 8.00037 4.14209Z"/>' +
    '<path fill="currentColor" fill-rule="evenodd" clip-rule="evenodd" d="M8.00037 1.4751C11.604 1.4751 14.5258 4.39683 14.5258 8.00049C14.5258 11.6041 11.604 14.5259 8.00037 14.5259C4.39671 14.5259 1.47498 11.6041 1.47498 8.00049C1.47498 4.39683 4.39671 1.4751 8.00037 1.4751ZM8.00037 2.52588C4.97661 2.52588 2.52576 4.97673 2.52576 8.00049C2.52576 11.0242 4.97661 13.4751 8.00037 13.4751C11.0241 13.4751 13.475 11.0242 13.475 8.00049C13.475 4.97673 11.0241 2.52588 8.00037 2.52588Z"/>' +
    "</svg>";

  const ICON_WARNING =
    '<svg width="20" height="20" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">' +
    '<path d="M9.995 12.315c.489 0 .875.37.875.842 0 .473-.386.843-.875.843-.488 0-.875-.37-.875-.843 0-.472.387-.842.875-.842ZM10.001 6c.478 0 .778.295.778.79 0 .042 0 .107-.006.16l-.08 3.716c-.016.456-.252.725-.698.725-.445 0-.681-.269-.692-.725L9.217 6.95c0-.053-.006-.118-.006-.16 0-.495.307-.79.79-.79Z"/>' +
    '<path fill-rule="evenodd" clip-rule="evenodd" d="M10 2.085a7.915 7.915 0 1 1 0 15.83 7.915 7.915 0 0 1 0-15.83Zm0 1.33a6.585 6.585 0 1 0 0 13.17 6.585 6.585 0 0 0 0-13.17Z"/>' +
    "</svg>";

  const ICON_CHECK =
    '<svg width="17" height="17" viewBox="0 0 17 17" fill="none" aria-hidden="true">' +
    '<path fill="currentColor" d="M12.8961 3.64101C13.1297 3.41418 13.4984 3.37523 13.7779 3.56581C14.0571 3.75635 14.1554 4.11331 14.0299 4.41347L13.9615 4.53847L7.71151 13.7045C7.59411 13.8767 7.4063 13.9877 7.19881 14.0072C6.99136 14.0267 6.78564 13.9533 6.63826 13.806L2.88826 10.056L2.79842 9.9457C2.6192 9.67407 2.64927 9.30496 2.88826 9.06581C3.12738 8.82669 3.49647 8.79676 3.76815 8.97597L3.8785 9.06581L7.03084 12.2182L12.8053 3.74941L12.8961 3.64101Z"/>' +
    "</svg>";

  const ICON_REPLY =
    '<svg width="28" height="28" viewBox="0 0 28 28" fill="none" aria-hidden="true">' +
    '<path fill="currentColor" d="M12.6961 20.1078C12.9614 20.1078 13.1788 20.0232 13.348 19.8539C13.5173 19.6846 13.602 19.4765 13.602 19.2294V16.3196H13.8216C15.2948 16.3196 16.5186 16.5484 17.4931 17.0059C18.4676 17.4634 19.2843 18.3098 19.9431 19.5451C20.0712 19.7922 20.2176 19.9477 20.3824 20.0118C20.5471 20.0758 20.7118 20.1078 20.8765 20.1078C21.0778 20.1078 21.2608 20.0232 21.4255 19.8539C21.5902 19.6846 21.6725 19.4353 21.6725 19.1059C21.6725 17.2301 21.3958 15.6105 20.8422 14.2471C20.2886 12.8837 19.433 11.8337 18.2755 11.0971C17.118 10.3605 15.6333 9.99216 13.8216 9.99216H13.602V7.09608C13.602 6.84902 13.5173 6.63399 13.348 6.45098C13.1788 6.26797 12.9569 6.17647 12.6824 6.17647C12.4993 6.17647 12.3346 6.21993 12.1882 6.30686C12.0418 6.39379 11.8725 6.52876 11.6804 6.71176L5.6549 12.3255C5.5085 12.4627 5.40784 12.6 5.35294 12.7373C5.29804 12.8745 5.27059 13.0118 5.27059 13.149C5.27059 13.2771 5.29804 13.4098 5.35294 13.5471C5.40784 13.6843 5.5085 13.8216 5.6549 13.9588L11.6804 19.6137C11.8542 19.7784 12.0212 19.902 12.1814 19.9843C12.3415 20.0667 12.5131 20.1078 12.6961 20.1078Z"/>' +
    "</svg>";

  const ICON_STOP =
    '<svg width="20" height="20" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">' +
    '<path d="M4.5 5.75C4.5 5.05964 5.05964 4.5 5.75 4.5H14.25C14.9404 4.5 15.5 5.05964 15.5 5.75V14.25C15.5 14.9404 14.9404 15.5 14.25 15.5H5.75C5.05964 15.5 4.5 14.9404 4.5 14.25V5.75Z"/>' +
    "</svg>";

  const ICON_CLOSE =
    '<svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true">' +
    '<path d="M3 3 9 9M9 3 3 9" stroke="currentColor" stroke-linecap="round" stroke-width="1.8"/>' +
    "</svg>";

  /*
   * The chevron the badge wears while the pills are out — Af, app-initial 50214.
   * Drawn at 20 x 21 and both filled and stroked at 0.6, which is what keeps it
   * legible at the 18 px `icon-sm` renders it into.
   */
  const ICON_CHEVRON =
    '<svg width="18" height="18" viewBox="0 0 20 21" fill="none" aria-hidden="true">' +
    '<path fill="currentColor" stroke="currentColor" stroke-width="0.6" d="M15.2793 7.71101C15.539 7.45131 15.961 7.45131 16.2207 7.71101C16.4804 7.97071 16.4804 8.39272 16.2207 8.65242L10.4707 14.4024C10.211 14.6621 9.78902 14.6621 9.52932 14.4024L3.77932 8.65242L3.69436 8.54792C3.52385 8.28979 3.55205 7.93828 3.77932 7.71101C4.00659 7.48374 4.3581 7.45554 4.61623 7.62605L4.72073 7.71101L10 12.9903L15.2793 7.71101Z"/>' +
    "</svg>";

  const ICONS = {
    clock: ICON_CLOCK,
    warning: ICON_WARNING,
    "check-circle": ICON_CHECK,
    spinner: ""
  };

  /* ── Geometry ───────────────────────────────────────────────────────────*/

  // The standard mascot uses a corner badge. The separate native voice-control
  // presentation supplies an arc position, which does not apply to this pet.
  const BADGE_CORNERS = ["top-start", "top-end", "bottom-start", "bottom-end"];
  const BADGE_DRAG_THRESHOLD = 4;
  /** rn / an in $t(): the inset from the edge of the screen, and the gap below. */
  const VIEWPORT_INSET = 8;
  const GAP_BELOW = 8;

  /** avatar-overlay-native-frame: the activity card, and Kl's stack ladder. */
  const CARD_HEIGHT = 54;
  /**
   * page 1160: Hr()'s three numbers. A pill is as wide as its widest line of text
   * plus 20 px of side spacing either end, never narrower than 200 and never wider
   * than 315 — which is also the answer when there is nothing to measure with.
   */
  const CARD_WIDTH = 315;
  const CARD_MIN_WIDTH = 200;
  const CARD_SIDE_SPACING = 20;
  /** js 6240: `mx-1.5` on the `•`, so the fold costs 6 px either side of it. */
  const INLINE_SEPARATOR_GAP = 12;
  /** Hr(): the room a card that is neither running nor waiting leaves for its controls. */
  const CONTROL_ROOM = 45;
  /** The family the cards are drawn in, for when the computed one comes back empty. */
  const FALLBACK_FAMILY = "ui-sans-serif, system-ui, sans-serif";
  /** app-initial 22034: how far each backing sits below the one in front. */
  const BACKING_OFFSET_Y = 10;
  /** Kl, in full: the three rungs a collapsed pile is drawn on. */
  const RUNGS = [
    { offsetY: 0, scale: 1 },
    { offsetY: 10, scale: 0.94 },
    { offsetY: 20, scale: 0.86 }
  ];

  /**
   * app-initial 21918: ube(), how far down a rung a backing starts.
   *
   * `offsetY + (height - 54) · (1 - scaleY)`. The second term is what keeps the
   * ladder honest on a card that is not 54 tall: a backing is scaled about its
   * top edge, so scaling alone would pull its bottom edge *up* by
   * `height · (1 - scaleY)`, and the correction pushes it back down by the part
   * of that the 54 px case did not have to pay for. It is zero at 54.
   */
  const rungOffset = (front, rung) => rung.offsetY + (front - CARD_HEIGHT) * (1 - rung.scale);

  /**
   * app-initial 21904: cbe(), how tall a collapsed pile stands.
   *
   * A pile is taller than the card in front of it. The backings are scaled about
   * their top edge and pushed down, so the last rung's bottom edge falls past the
   * front card's and peeks out below it — which is the whole reason a pile reads
   * as a pile. cbe() is `max(front, ube(front, rung) + front·scaleY)`, and every
   * rung is measured off the *front* card because fbe()'s collapsed branch builds
   * all three out of `{...viewport, height: items[0].height}` (21929). At a 54 px
   * card that is 54 for one entry, 60.76 for two, 66.44 for three or more,
   * whatever is behind them.
   */
  function pileHeight(count, front = CARD_HEIGHT) {
    if (count <= 0) return 0;
    const rung = RUNGS[Math.min(count, RUNGS.length) - 1];
    return Math.max(front, rungOffset(front, rung) + front * rung.scale);
  }

  /**
   * app-initial 21924: fbe()'s expanded branch, and Gl's eight slots.
   *
   * The page hands fbe() a 208 px viewport and the *whole* list, cards go in
   * gbe(8) apart, and the viewport is `min(208, contentHeight)` — so a short list
   * makes a short tray and a long one scrolls.
   *
   * Gl's eight slots are a draw pool, not a cap. Up to eight items fbe() lays all
   * of them out; past eight it keeps the ones overlapping the viewport grown by
   * _be(56) of overscan, pads that set back up to eight with whichever excluded
   * cards are nearest the window, and hands item i the pool slot at `i % 8`. The
   * ninth thread is not undrawable — it is off-screen until it is scrolled to.
   */
  const STACK_GAP = 8;
  const STACK_VIEWPORT_HEIGHT = 208;
  const STACK_SLOTS = 8;
  const STACK_OVERSCAN = 56;

  /**
   * app-initial 22117: proximityEnterDistance and proximityExitDistance.
   *
   * The cluster does not open on hover — it opens when the cursor comes within 40
   * px of the pet and closes when it passes 56, which is 16 px of hysteresis so a
   * cursor resting on the boundary cannot make it flicker. Leaving waits
   * compactDismissDelayMs first, so crossing the gap between the pet and its own
   * cards does not shut them.
   */
  const PROXIMITY_ENTER_PX = 40;
  const PROXIMITY_EXIT_PX = 56;
  const DISMISS_DELAY_MS = 300;

  /*
   * qr(): whether the subtitle folds up onto the title's line.
   *
   * `title.length <= 20 && body.length > 40`, once the kind and waitingRequest
   * tests — which Antigravity can never fail — are taken out of it (frame 2819).
   *
   * Nothing is shortened on the way in. jr() (frame 2261) does cut at 48
   * characters, but only inside lr(), which formats the metadata of a waiting
   * request one value at a time and never sees a title or a body: Kr() hands the
   * subtitle over whole (2815), qr() measures the whole of it, and so does Hr()
   * when it works out how wide the card should be. What shortens a card's text is
   * CSS and only CSS — one line with an ellipsis on it, or two with a clamp.
   */
  const INLINE_TITLE_MAX = 20;
  const INLINE_BODY_MIN = 40;

  /**
   * frame 4710 and 140: the composer's wrapper is `relative h-10 w-[344px]
   * shrink-0`, and _QuickChatMaterial_ inside it is 40 px tall. Written out
   * because the hit-test filter needs the pill's box before it has been laid out.
   *
   * The form caps itself at `calc(100vw - 12px)`, so a window narrower than the
   * pill shrinks the pill instead of pushing it off the edge.
   */
  const CHAT_WIDTH = 344;
  const CHAT_HEIGHT = 40;
  const CHAT_VIEWPORT_INSET = 12;
  /** `gap-2` on the column that holds the stack and the composer. */
  const COLUMN_GAP = 8;

  /* ── The state the pet is in ────────────────────────────────────────────*/

  const clampWidth = (value) => {
    const asNumber = typeof value === "number" && Number.isFinite(value) ? value : DEFAULT_WIDTH_PX;
    return Math.round(Math.min(MAX_WIDTH_PX, Math.max(MIN_WIDTH_PX, asNumber)));
  };

  /** A sheet has to be fetchable by the document, so only these two are any use. */
  const SHEET_URL = /^(?:https?:\/\/|data:image\/)/i;

  /** True in the transparent desktop window, false in Antigravity's own. */
  const desktop = data?.desktop === true;

  let config = {
    size: DEFAULT_WIDTH_PX,
    force: "auto",
    sheet: "",
    activity: true,
    petId: "rocky",
    autonomousActions: true,
    allowFullscreenSkill: true,
    voiceAlerts: true,
    readAllMode: true,
    autoCompactHandoff: false,
    autoCompactThreshold: 85,
    ...(data?.config ?? {})
  };

  /** The activity entries, already sorted and trimmed by the sensor. */
  let entries = Array.isArray(data?.entries) ? data.entries : [];
  /** Work is independent of notification priority, dismissal, and visibility. */
  let working = data?.working === true || entries.some((entry) => entry.status === "running");

  let width = clampWidth(config.size);
  let height = Math.round((width * SHEET.cellHeight) / SHEET.cellWidth);
  let x = 0;
  let y = 0;

  /** What the agent is doing, as a pet state. */
  let statusState = "idle";
  /** An override that outranks it: which way a dragged pet is being carried. */
  let transient = null;
  /** Where the cursor was last seen, in this document's coordinates. */
  let pointerAt = null;
  /**
   * Where the caret was when the composer last changed, and the reading of the
   * composer that produced it.
   *
   * `w?.caretPoint` (frame 3805) is state rather than a measurement taken on
   * demand: the editor reports it on change, and until it has, there is nothing to
   * look at. Which is why a composer that has been opened but not typed into does
   * not turn the pet's head — the point arrives with the first keystroke. hi()
   * (frame 3428) is the reading the report is gated on, so a keystroke that moves
   * nothing measures nothing.
   */
  let caretAt = null;
  let caretReading = null;
  /** Whether the cursor is on the sprite itself. This is what makes it jump. */
  let hovering = false;
  /**
   * Whether the cursor is *near* the pet, which is a different question.
   *
   * Codex opens the control cluster on proximity, not on hover: pet-pointer-
   * proximity-changed fires at 40 px and stops at 56, and nothing about it needs
   * the cursor to be over the sprite. The two signals do different jobs — this one
   * opens the cluster and the tray, `hovering` makes the pet jump.
   */
  let nearby = false;
  /** Which card the cursor is over, if any: Ui()'s `d`, isPointerSurfaceHovered. */
  let hoveredKey = null;
  /**
   * Whether the stack is open. native-page 2050 starts it closed, so the pile is
   * what you meet first and the list is what a click on the pile gets you.
   */
  let stackExpanded = false;
  /**
   * Whether the pills have been stashed, which is the badge's other job.
   *
   * `areActivityPillsVisible` is not a hover state and not derived from anything:
   * the page reads it out of a persisted setting — `dt = z(wa) ?? b(Ca, !0)`, page
   * 2049 — and the only things that write it are the two controls the badge turns
   * into. Default on, so the pills are out until someone puts them away.
   */
  let stashed = data?.activityPillsVisible === false;
  let badgeCorner = BADGE_CORNERS.includes(data?.badgeCorner) ? data.badgeCorner : "top-end";
  let badgeDrag = null;
  let suppressBadgeClick = false;
  let badgeClickTimer;
  let badgeAnimation;
  let badgeVisible = false;
  let artworkCenter = 0.5;
  let artworkMeasurement = 0;
  /** Requested scroll position; Codex clamps its presentation without overwriting it. */
  let scrollOffset = 0;
  /** Whether the quick-chat pill is showing. */
  let chatOpen = false;
  let menuOpen = false;
  let menuFocus = null;
  let menuRequest = null;
  let menuSequence = 0;
  /** Codex's inline follow-up belongs to its notification, independently of quick chat. */
  let replyState = null;
  let replySequence = 0;
  let replyRevision = 0;
  let replyLayoutTimer;
  let replyFrame;
  let revealReply = false;
  /**
   * Where layout() last put the tray and the chat pill.
   *
   * The hit test needs these to decide whether a cursor is worth asking the
   * document about, and measuring them would defeat the point of asking.
   */
  let trayRect = { left: 0, top: 0, right: 0, bottom: 0 };
  let chatRect = { left: 0, top: 0, right: 0, bottom: 0 };

  let playing = "idle";
  let sequence = buildSequence("idle", false);
  let frameIndex = 0;
  let frameTimer;
  /** Whether the last paint drew a direction, which suspends the sequence. */
  let looking = false;
  let momentumTimer;
  /** compactDismissDelayMs: the wait before a departing cursor closes anything. */
  let dismissTimer;
  let disposed = false;

  /**
   * Live drag state, or null when nobody is holding the pet.
   *
   * `x` and `y` are the last *accepted* pointer position rather than the latest
   * one. Codex only accepts a move once the pointer has travelled 4 px on either
   * axis since the last accepted point, so the whole drag advances in 4 px steps
   * — not just the start of it. That is what keeps a held pet from trembling.
   */
  let drag = null;

  const cleanups = [];
  const track = (cleanup) => void cleanups.push(cleanup);

  /** Adds a listener and remembers how to take it off again. */
  const on = (target, type, handler, options) => {
    target.addEventListener(type, handler, options);
    track(() => target.removeEventListener(type, handler, options));
  };

  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

  /* ── The elements ───────────────────────────────────────────────────────
   *
   * Two for the pet — a positioned wrapper that takes the pointer and the sprite
   * inside it, so the pickup scale never disturbs background-position — plus the
   * tray and the quick-chat pill.
   *
   * The tray has two shapes and one set of elements. Collapsed it is a pile: the
   * front card carries the text and two empty backings sit behind it on Kl's
   * rungs. Expanded it is a 208 px window onto up to eight full cards. Cards are
   * built as they are first needed and then kept, because the pile is what a
   * session mostly shows and building eight of them for it would be waste.
   *
   * `data-pet-hit` is how the desktop half knows which pixels belong to the pet:
   * everything without it is a hole the pointer falls through.
   */

  const make = (tag, className, into) => {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (into) into.append(element);
    return element;
  };

  const pet = make("div", "bettergravity-pet");
  pet.setAttribute("role", "group");
  pet.setAttribute("aria-label", "Pet");
  pet.dataset.petHit = "pet";
  pet.dataset.petBadge = "hidden";
  pet.dataset.petBadgeKind = "chevron";
  pet.dataset.petCluster = "closed";
  pet.dataset.petTone = "idle";

  const sprite = make("div", "bettergravity-pet__body", pet);
  sprite.setAttribute("aria-hidden", "true");
  const mechaCanvas = make("canvas", "amd-gundam-rig-canvas", pet);
  mechaCanvas.setAttribute("aria-hidden", "true");
  mechaCanvas.hidden = true;
  const deskCanvas = make("canvas", "amd-pet-desk-canvas", pet);
  deskCanvas.setAttribute("aria-hidden", "true");
  deskCanvas.hidden = true;
  const petFxLayer = make("div", "amd-pet-fx", pet);
  petFxLayer.setAttribute("aria-hidden", "true");
  const petBubble = make("div", "amd-pet-bubble", pet);
  petBubble.setAttribute("aria-hidden", "true");
  const skillCanvas = make("canvas", "amd-pet-skill-canvas");
  skillCanvas.setAttribute("aria-hidden", "true");
  skillCanvas.hidden = true;
  const badge = make("button", "bettergravity-pet__badge", pet);
  badge.type = "button";
  badge.dataset.petHit = "badge";
  const badgeCount = make("span", "bettergravity-pet__badge-count", badge);
  const badgeChevron = make("span", "bettergravity-pet__badge-chevron", badge);
  badgeChevron.innerHTML = ICON_CHEVRON;

  const tray = make("div", "bettergravity-pet-tray");
  tray.setAttribute("aria-hidden", "true");
  tray.dataset.petTray = "closed";
  tray.dataset.petStack = "collapsed";
  tray.dataset.petTone = "idle";

  /*
   * The two empty backings, furthest back first. fbe()'s collapsed branch gives
   * every slot after the first a zero-height content rect, which is to say the
   * pile behind the front card is genuinely blank — two pieces of the same
   * material on Kl's lower rungs, and nothing written on either.
   */
  const backings = [2, 1].map((slot) => {
    const backing = make("div", "bettergravity-pet-card", tray);
    backing.dataset.petSlot = String(slot);
    backing.hidden = true;
    return backing;
  });

  /**
   * A card, built once and reused. Eight of them at most, which is Gl's length.
   *
   * Every part named in Ui() that Antigravity can actually reach is here: the
   * content with its title and its body line, the trailing status glyph, the
   * reply/stop row, and the dismiss cross on the corner. The one thing missing is
   * the expand chevron, and it is missing because `be = V != null && ye` needs a
   * waitingRequest — a realtime-voice question — which nothing here produces.
   */
  function buildCard() {
    const root = make("div", "bettergravity-pet-card", tray);
    root.dataset.petHit = "card";
    root.dataset.petPill = "default";
    root.dataset.petInline = "false";
    root.hidden = true;

    const header = make("div", "bettergravity-pet-card__header", root);
    const content = make("div", "bettergravity-pet-card__content", header);
    const text = make("div", "bettergravity-pet-card__text", content);
    const body = make("div", "bettergravity-pet-card__body", content);

    const status = make("div", "bettergravity-pet-card__status", header);
    status.setAttribute("role", "img");
    const statusDisc = make("span", "bettergravity-pet-card__status-disc", status);
    statusDisc.hidden = true;

    const controls = make("div", "bettergravity-pet-card__controls", header);
    controls.dataset.petControls = "default";
    const reply = make("button", "bettergravity-pet-card__control", controls);
    reply.type = "button";
    reply.dataset.petControl = "reply";
    reply.dataset.petHit = "control";
    reply.innerHTML = ICON_REPLY;
    const stop = make("div", "bettergravity-pet-card__control", controls);
    stop.dataset.petControl = "stop";
    stop.dataset.petHit = "control";
    stop.innerHTML = ICON_STOP;
    /*
     * js 6535. A finished card's row is one childless button instead of the pair:
     * a 28 px hit target laid straight over the green check, its own background
     * taken to zero so the check is all you see. The row's inset (14.5 + 14) and
     * the status box's (13 + 15.5) both come out at 28.5 from the right edge,
     * which is how the two land on top of one another.
     */
    const dismiss = make("div", "bettergravity-pet-card__control", controls);
    dismiss.dataset.petControl = "success";
    dismiss.dataset.petHit = "control";
    dismiss.hidden = true;

    const close = make("div", "bettergravity-pet-card__close", root);
    close.dataset.petControl = "close";
    close.dataset.petHit = "control";
    close.innerHTML = ICON_CLOSE;

    const replyBox = make("div", "bettergravity-pet-card__reply", root);
    replyBox.inert = true;
    const replyForm = make("form", "bettergravity-pet-card__reply-form", replyBox);
    const replyInput = make("textarea", "bettergravity-pet-card__reply-input", replyForm);
    replyInput.rows = 1;
    replyInput.placeholder = "Follow up";
    const replyError = make("div", "bettergravity-pet-card__reply-error", replyForm);
    replyError.setAttribute("role", "alert");
    replyError.textContent = "Unable to send reply";
    replyError.hidden = true;

    const card = {
      root,
      header,
      content,
      text,
      body,
      status,
      statusDisc,
      controls,
      reply,
      stop,
      dismiss,
      close,
      replyBox,
      replyForm,
      replyInput,
      replyError
    };
    wireReply(card);
    cardResizeObserver?.observe(root);
    cardResizeObserver?.observe(replyForm);
    return card;
  }

  /** Built on demand: a pile needs one, an open stack up to eight. */
  const cards = [];
  const cardAt = (index) => {
    while (cards.length <= index && cards.length < STACK_SLOTS) {
      const built = buildCard();
      cards.push(built);
    }
    return cards[index];
  };
  const cardFor = (key) => cards.find((card) => card.root.dataset.petKey === key);

  /*
   * Quick chat. frame 140: a 40 px pill with the reply glyph on the end of it,
   * stacked with the activity tray in one column — see layout().
   *
   * Two placeholders, and which one is showing says what the pill is for:
   * `De = hasNotifications ? startNewTaskPlaceholder : askPlaceholder` (frame
   * 5496), whose own descriptions are "when the floating pet has activity" and
   * "when the floating pet is idle" (7412). The idle one is reachable because the
   * pill outlives the cards: it comes out over the tray and stays until the
   * cursor leaves the pet altogether, so the last card being dismissed under it
   * turns "Start new chat" back into "Ask".
   */
  const chat = make("div", "bettergravity-pet-chat");
  chat.dataset.petHit = "chat";
  chat.dataset.petChat = "closed";
  const chatInput = make("input", "bettergravity-pet-chat__input", chat);
  chatInput.type = "text";
  chatInput.placeholder = "Hỏi Antigravity…";
  chatInput.setAttribute("aria-label", "Trò chuyện nhanh");
  const chatSend = make("div", "bettergravity-pet-card__control bettergravity-pet-chat__send", chat);
  chatSend.dataset.petControl = "send";
  chatSend.dataset.petHit = "control";
  chatSend.innerHTML = ICON_REPLY;

  // Context menu
  const petMenu = make("div", "bettergravity-pet-menu");
  petMenu.setAttribute("role", "menu");
  petMenu.setAttribute("aria-label", "Thú cưng");
  petMenu.dataset.petHit = "menu";
  petMenu.hidden = true;
  const skillPetItem = make("button", "bettergravity-pet-menu__item", petMenu);
  skillPetItem.type = "button";
  skillPetItem.setAttribute("role", "menuitem");
  skillPetItem.textContent = "✨ Tung tuyệt kỹ toàn màn hình";
  const voiceTestItem = make("button", "bettergravity-pet-menu__item", petMenu);
  voiceTestItem.type = "button";
  voiceTestItem.setAttribute("role", "menuitem");
  voiceTestItem.textContent = "🗣️ Nghe thử giọng thú cưng";
  const voiceToggleItem = make("button", "bettergravity-pet-menu__item", petMenu);
  voiceToggleItem.type = "button";
  voiceToggleItem.setAttribute("role", "menuitem");
  voiceToggleItem.textContent = "🔊 Giọng nói đọc từng bước: Đang bật";
  const actionPetItem = make("button", "bettergravity-pet-menu__item", petMenu);
  actionPetItem.type = "button";
  actionPetItem.setAttribute("role", "menuitem");
  actionPetItem.textContent = "🎭 Đổi cử chỉ ngẫu nhiên";
  const closePetItem = make("button", "bettergravity-pet-menu__item", petMenu);
  closePetItem.type = "button";
  closePetItem.setAttribute("role", "menuitem");
  closePetItem.textContent = "Ẩn thú cưng";
  pet.setAttribute("aria-haspopup", "menu");

  /* ── AMD+ Live Monitor HUD (Steps + Context Limit + Usage) ─────────────── */
  const MONITOR_WIDTH = 296;
  let monitorTelemetry = data?.telemetry ?? null;
  let monitorRect = { left: 0, top: 0, right: 0, bottom: 0 };

  const monitor = make("div", "amd-pet-monitor");
  monitor.dataset.petHit = "monitor";
  monitor.hidden = true;

  const monHead = make("div", "amd-pet-monitor__head", monitor);
  const monHeadLeft = make("div", "amd-pet-monitor__head-left", monHead);
  const monDot = make("span", "amd-pet-monitor__dot", monHeadLeft);
  void monDot;
  const monBrand = make("span", "amd-pet-monitor__brand", monHeadLeft);
  monBrand.textContent = "AMD+";
  const monModel = make("span", "amd-pet-monitor__model", monHeadLeft);
  monModel.textContent = "Antigravity";
  const monCompactLine = make("span", "amd-pet-monitor__compact-line", monHeadLeft);
  const monHeadRight = make("div", "amd-pet-monitor__head-right", monHead);
  const monTier = make("span", "amd-pet-monitor__tier", monHeadRight);
  monTier.hidden = true;
  const ICON_VOICE_FULL =
    '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    '<polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/>' +
    '<path d="M15.54 8.46a5 5 0 0 1 0 7.07"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14"/>' +
    '</svg>';
  const ICON_VOICE_DONE_ONLY =
    '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    '<polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/>' +
    '<line x1="22" y1="9" x2="16" y2="15"/><line x1="16" y1="9" x2="22" y2="15"/>' +
    '</svg>';
  const monVoiceBtn = make("button", "amd-pet-monitor__voice-btn", monHeadRight);
  monVoiceBtn.type = "button";
  monVoiceBtn.dataset.petHit = "monitor";
  monVoiceBtn.dataset.active = config.readAllMode !== false ? "true" : "false";
  monVoiceBtn.setAttribute(
    "aria-label",
    config.readAllMode !== false
      ? "Đang bật Nhân viên đọc hết — bấm để tắt (chỉ báo khi xong)"
      : "Đang tắt đọc chi tiết (chỉ báo khi xong) — bấm để bật đọc hết"
  );
  monVoiceBtn.innerHTML = config.readAllMode !== false ? ICON_VOICE_FULL : ICON_VOICE_DONE_ONLY;
  const monToggle = make("button", "amd-pet-monitor__toggle", monHeadRight);
  monToggle.type = "button";
  monToggle.dataset.petHit = "monitor";
  monToggle.setAttribute("aria-label", "Thu gọn / Mở rộng bảng theo dõi");
  monToggle.textContent = "▾";

  const monBody = make("div", "amd-pet-monitor__body", monitor);

  // 1. Live Steps
  const monStepsWrap = make("div", "amd-pet-monitor__steps", monBody);
  const monStepCur = make("div", "amd-pet-monitor__step-current", monStepsWrap);
  const monStepBadge = make("span", "amd-pet-monitor__step-badge", monStepCur);
  monStepBadge.textContent = "✨";
  const monStepText = make("span", "amd-pet-monitor__step-text", monStepCur);
  monStepText.textContent = "Sẵn sàng hỗ trợ";
  const monStepList = make("div", "amd-pet-monitor__step-list", monStepsWrap);

  // 2. Context Limit
  const monCtxWrap = make("div", "amd-pet-monitor__metric", monBody);
  const monCtxRow = make("div", "amd-pet-monitor__metric-row", monCtxWrap);
  const monCtxTitle = make("span", "amd-pet-monitor__metric-title", monCtxRow);
  monCtxTitle.textContent = "Giới hạn Context";
  const monCtxVal = make("span", "amd-pet-monitor__metric-val", monCtxRow);
  monCtxVal.textContent = "0 / 1.0M (0%)";
  const monCtxBar = make("div", "amd-pet-monitor__bar", monCtxWrap);
  const monCtxFill = make("div", "amd-pet-monitor__bar-fill", monCtxBar);
  const monCtxHint = make("span", "amd-pet-monitor__hint", monCtxWrap);
  monCtxHint.hidden = true;

  // Ô tích chọn: Tự động nén & chuyển cuộc trò chuyện mới khi gần đầy Context
  const monAutoRow = make("div", "amd-pet-monitor__auto-row", monCtxWrap);
  const monAutoLabel = make("label", "amd-pet-monitor__auto-check", monAutoRow);
  const monAutoInput = document.createElement("input");
  monAutoInput.type = "checkbox";
  monAutoInput.className = "amd-pet-monitor__auto-input";
  monAutoInput.checked = config.autoCompactHandoff === true;
  const monAutoBox = make("span", "amd-pet-monitor__auto-box", monAutoLabel);
  void monAutoBox;
  const monAutoText = make("span", "amd-pet-monitor__auto-text", monAutoLabel);
  monAutoText.textContent = "Tự nén & chuyển chat mới";
  monAutoLabel.prepend(monAutoInput);
  monAutoLabel.title =
    "Tích chọn để khi Context gần chạm ngưỡng, Pet tự đợi AI xong lượt, nén ngữ cảnh, tạo cuộc trò chuyện mới và tự gửi để chạy tiếp. Bỏ tích để dùng /compact thủ công.";

  const AUTO_THRESHOLDS = [75, 80, 85, 90];
  const monAutoPctBtn = make("button", "amd-pet-monitor__auto-pct", monAutoRow);
  monAutoPctBtn.type = "button";
  monAutoPctBtn.title = "Bấm để đổi ngưỡng % Context tự động kích hoạt (75% · 80% · 85% · 90%)";
  monAutoPctBtn.textContent = `≥${Number(config.autoCompactThreshold) || 85}%`;

  // 3. Usage / Quota
  const monUsageWrap = make("div", "amd-pet-monitor__metric", monBody);
  const monUsageRow = make("div", "amd-pet-monitor__metric-row", monUsageWrap);
  const monUsageTitle = make("span", "amd-pet-monitor__metric-title", monUsageRow);
  monUsageTitle.textContent = "Mức sử dụng";
  const monUsageVal = make("span", "amd-pet-monitor__metric-val", monUsageRow);
  monUsageVal.textContent = "Hôm nay: 0 tok";
  const monQuotaGrid = make("div", "amd-pet-monitor__quota-grid", monUsageWrap);

  function fmtTok(n) {
    const v = Number(n) || 0;
    if (v >= 1_000_000) return `${(v / 1_000_000).toFixed(v >= 10_000_000 ? 1 : 2)}M`;
    if (v >= 1_000) return `${(v / 1_000).toFixed(v >= 100_000 ? 0 : 1)}K`;
    return String(Math.round(v));
  }

  function stepEmoji(kind, status) {
    if (status === "error") return "⚠️";
    if (status === "waiting") return "⏳";
    switch (kind) {
      case "read": return "📖";
      case "edit": return "✏️";
      case "cmd": return "⚡";
      case "search": return "🔍";
      case "plan": return "📋";
      case "think": return "💭";
      default: return status === "running" ? "⚡" : "✨";
    }
  }

  function renderMonitor() {
    const enabled = config.monitor !== false;
    monitor.hidden = !enabled;
    if (!enabled) return;

    const compact = config.monitorCompact === true;
    monitor.dataset.compact = compact ? "true" : "false";
    monToggle.textContent = compact ? "▸" : "▾";
    const readAllOn = config.readAllMode !== false && config.voiceAlerts !== false;
    monVoiceBtn.dataset.active = readAllOn ? "true" : "false";
    monVoiceBtn.innerHTML = readAllOn ? ICON_VOICE_FULL : ICON_VOICE_DONE_ONLY;
    monVoiceBtn.setAttribute(
      "aria-label",
      readAllOn
        ? "Đang bật Nhân viên đọc hết — bấm để tắt (chỉ báo khi xong)"
        : "Đang tắt đọc chi tiết (chỉ báo khi xong) — bấm để bật đọc hết"
    );

    const tel = monitorTelemetry || {};
    const conv = tel.activeConversation || null;
    const isWork = working || tel.isWorking === true;
    monitor.dataset.working = isWork ? "true" : "false";

    monModel.textContent = (conv?.modelDisplayName || tel.modelDisplayName || "Antigravity").trim();

    const tierRaw = String(tel.accountTier || "").trim();
    if (tierRaw) {
      monTier.hidden = false;
      monTier.textContent = tierRaw.toUpperCase();
      monTier.dataset.tier = tierRaw.toLowerCase();
    } else {
      monTier.hidden = true;
    }

    // Steps
    const steps = Array.isArray(tel.liveSteps) && tel.liveSteps.length > 0
      ? tel.liveSteps
      : Array.isArray(conv?.steps)
        ? conv.steps
        : [];
    const currentStep = steps[steps.length - 1] || null;
    const primaryLabel = currentStep
      ? (currentStep.detail ? `${currentStep.label}: ${currentStep.detail}` : currentStep.label)
      : isWork
        ? (entries[0]?.title ? `Đang xử lý: ${entries[0].title}` : "Antigravity đang xử lý…")
        : "Đang nghỉ · Sẵn sàng";

    monStepBadge.textContent = currentStep ? stepEmoji(currentStep.kind, currentStep.status) : (isWork ? "⚡" : "💤");
    monStepText.textContent = primaryLabel;

    monStepList.replaceChildren();
    const recentSteps = steps.slice(-4, -1).reverse();
    monStepList.hidden = recentSteps.length === 0;
    for (const st of recentSteps) {
      const row = make("div", "amd-pet-monitor__step-item", monStepList);
      row.dataset.status = st.status || "done";
      const mk = make("span", "amd-pet-monitor__step-item-mark", row);
      mk.textContent = st.status === "running" ? "⚡" : st.status === "error" ? "✕" : "✓";
      const lb = make("span", "amd-pet-monitor__step-item-label", row);
      lb.textContent = st.detail ? `${st.label}: ${st.detail}` : st.label;
    }

    // Context Limit
    const ctxUsed = Number(conv?.latestContextTokens) || 0;
    const ctxLimit = Math.max(1, Number(conv?.contextLimitTokens) || 1_000_000);
    const ctxPct = Math.min(100, Math.max(0, Number(conv?.contextPercent) || (ctxUsed / ctxLimit) * 100));
    const ctxPctStr = ctxPct >= 10 ? `${Math.round(ctxPct)}%` : `${ctxPct.toFixed(1)}%`;
    const autoOn = config.autoCompactHandoff === true;
    const autoThreshold = Math.min(95, Math.max(60, Number(config.autoCompactThreshold) || 85));
    monAutoInput.checked = autoOn;
    monAutoRow.dataset.enabled = autoOn ? "true" : "false";
    monAutoPctBtn.textContent = `≥${autoThreshold}%`;
    monCtxVal.textContent = `${fmtTok(ctxUsed)} / ${fmtTok(ctxLimit)} (${ctxPctStr})`;
    monCtxFill.style.width = `${Math.max(ctxUsed > 0 ? 3 : 0, ctxPct)}%`;
    monCtxFill.dataset.level = ctxPct >= autoThreshold ? "danger" : ctxPct >= Math.max(55, autoThreshold - 20) ? "warn" : "ok";

    const autoStatusText = String(tel.autoCompactStatus || "").trim();
    if (autoStatusText) {
      monCtxHint.hidden = false;
      monCtxHint.dataset.mode = "auto";
      monCtxHint.textContent = autoStatusText;
    } else if (ctxPct >= autoThreshold) {
      monCtxHint.hidden = false;
      monCtxHint.dataset.mode = autoOn ? "auto" : "manual";
      monCtxHint.textContent = autoOn
        ? "⚡ Đạt ngưỡng Context — chờ AI xong lượt để tự nén & mở chat mới..."
        : "Context gần đầy — gợi ý gõ /compact thủ công";
    } else {
      monCtxHint.hidden = true;
    }

    // Usage & Quotas
    const todayTok = Number(tel.todayTokens) || 0;
    const todayTurns = Number(tel.todayTurns) || 0;
    monUsageVal.textContent = todayTurns > 0
      ? `Hôm nay: ${fmtTok(todayTok)} · ${todayTurns} lượt`
      : `Hôm nay: ${fmtTok(todayTok)} tok`;

    const quotas = Array.isArray(tel.quotaWindows) ? tel.quotaWindows.slice(0, 3) : [];
    monQuotaGrid.replaceChildren();
    monQuotaGrid.hidden = quotas.length === 0;
    for (const q of quotas) {
      const pct = Math.min(100, Math.max(0, Math.round(Number(q.remainingPercent) || 0)));
      const pill = make("div", "amd-pet-monitor__quota-pill", monQuotaGrid);
      const top = make("div", "amd-pet-monitor__quota-top", pill);
      const nm = make("span", "amd-pet-monitor__quota-name", top);
      nm.textContent = q.label || "Hạn mức";
      const pc = make("span", "amd-pet-monitor__quota-pct", top);
      pc.textContent = `${pct}%`;
      const bar = make("div", "amd-pet-monitor__quota-bar", pill);
      const fill = make("div", "amd-pet-monitor__quota-bar-fill", bar);
      fill.style.width = `${pct}%`;
      fill.dataset.level = pct <= 15 ? "danger" : pct <= 40 ? "warn" : "ok";
      if (q.resetText) {
        const rs = make("span", "amd-pet-monitor__quota-reset", pill);
        rs.textContent = q.resetText;
      }
    }

    // Compact 1-line summary
    const firstQ = quotas[0] ? ` · ${quotas[0].label} ${Math.round(quotas[0].remainingPercent)}%` : "";
    monCompactLine.textContent = `${primaryLabel.slice(0, 22)}${primaryLabel.length > 22 ? "…" : ""} · Ctx ${ctxPctStr}${firstQ}`;
  }

  on(monVoiceBtn, "click", (event) => {
    event.stopPropagation();
    const nextReadAll = !(config.readAllMode !== false);
    config = { ...config, readAllMode: nextReadAll, voiceAlerts: true };
    if (!nextReadAll) {
      speechQueue.length = 0;
      isQueueSpeaking = false;
      try { window.speechSynthesis?.cancel?.(); } catch {}
    }
    renderMonitor();
    host.send({ t: "read-all-mode", enabled: nextReadAll });
    showBubble(
      nextReadAll
        ? "🗣️ Bật chế độ Nhân viên: Đọc hết mọi nội dung Antigravity!"
        : "🔔 Đã tắt đọc chi tiết — chỉ báo khi xong / cần xác nhận",
      2600
    );
  });

  on(monToggle, "click", (event) => {
    event.stopPropagation();
    const nextCompact = !(config.monitorCompact === true);
    config = { ...config, monitorCompact: nextCompact };
    renderMonitor();
    layout();
    host.send({ t: "monitor-compact", compact: nextCompact });
  });

  on(monAutoRow, "pointerdown", (event) => {
    event.stopPropagation();
  });

  on(monAutoInput, "change", (event) => {
    event.stopPropagation();
    const nextEnabled = monAutoInput.checked === true;
    const thr = Number(config.autoCompactThreshold) || 85;
    config = { ...config, autoCompactHandoff: nextEnabled, autoCompactThreshold: thr };
    renderMonitor();
    layout();
    host.send({ t: "auto-compact-handoff", enabled: nextEnabled, threshold: thr });
  });

  on(monAutoPctBtn, "click", (event) => {
    event.stopPropagation();
    const cur = Number(config.autoCompactThreshold) || 85;
    const idx = AUTO_THRESHOLDS.indexOf(cur);
    const nextThr = AUTO_THRESHOLDS[(idx + 1) % AUTO_THRESHOLDS.length];
    const enabled = config.autoCompactHandoff === true;
    config = { ...config, autoCompactThreshold: nextThr };
    renderMonitor();
    host.send({ t: "auto-compact-handoff", enabled, threshold: nextThr });
  });

  /* ── Which sheet, and how big ───────────────────────────────────────────*/

  /** Set when a custom sheet was asked for and could not be used. */
  let sheetProblem = "";
  let sheetObjectUrl = "";

  function releaseSheetObjectUrl() {
    if (!sheetObjectUrl) return;
    URL.revokeObjectURL(sheetObjectUrl);
    sheetObjectUrl = "";
  }
  track(releaseSheetObjectUrl);

  function sheetImageUrl(custom) {
    // A generated sheet can put megabytes in the sprite's style attribute.
    // Updating its frame then makes the theme's style selectors scan that
    // image again. A local URL keeps the exact bytes out of the moving style.
    if (typeof URL.createObjectURL !== "function" || typeof URL.revokeObjectURL !== "function") return custom;
    const match = /^data:(image\/[^;,]+);base64,([\s\S]+)$/i.exec(custom);
    if (!match) return custom;
    try {
      const binary = atob(match[2]);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
      return URL.createObjectURL(new Blob([bytes], { type: match[1] }));
    } catch {
      // Keep the original image path when conversion is unavailable.
      return custom;
    }
  }

  // Use one stable center for the idle artwork. Transparent padding and a thin
  // tail can leave the visible body off-center within an otherwise valid sheet.
  // Measuring once per sheet keeps the card column still while frames animate.
  async function measureArtwork() {
    const measurement = ++artworkMeasurement;
    artworkCenter = 0.5;
    if (typeof Image !== "function" || typeof Image.prototype.decode !== "function") return;
    try {
      const background = getComputedStyle(sprite).backgroundImage;
      if (!background.startsWith("url(")) return;
      const image = new Image();
      image.src = JSON.parse(background.slice(4, -1));
      await image.decode();
      if (disposed || measurement !== artworkMeasurement) return;
      const canvas = document.createElement("canvas");
      canvas.width = SHEET.cellWidth;
      canvas.height = SHEET.cellHeight;
      const context = canvas.getContext("2d", { willReadFrequently: true });
      if (!context) return;
      let mass = 0;
      let weightedX = 0;
      for (let frame = 0; frame < SHEET.columns; frame++) {
        context.clearRect(0, 0, canvas.width, canvas.height);
        context.drawImage(image, frame * image.naturalWidth / SHEET.columns, 0,
          image.naturalWidth / SHEET.columns, image.naturalHeight / SHEET.rows,
          0, 0, canvas.width, canvas.height);
        const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
        for (let index = 3; index < pixels.length; index += 4) {
          const alpha = pixels[index];
          mass += alpha;
          weightedX += alpha * (((index - 3) / 4) % canvas.width + 0.5);
        }
      }
      if (mass > 0) {
        const measured = weightedX / mass / canvas.width;
        artworkCenter = Math.abs(measured - 0.5) < 0.01 ? 0.5 : measured;
        layout();
      }
      canvas.width = canvas.height = 0;
    } catch {
      // Cross-origin sheets without canvas access keep their geometric center.
    }
  }

  function applySheet() {
    const custom = typeof config.sheet === "string" ? config.sheet.trim() : "";

    if (custom.length === 0 || !SHEET_URL.test(custom)) {
      sheetProblem = custom.length === 0 ? "" : "the sprite sheet needs an http, https, or data URL";
      sprite.style.removeProperty("background-image");
      pet.dataset.pet = "rocky";
      releaseSheetObjectUrl();
      void measureArtwork();
      return;
    }

    sheetProblem = "";
    pet.dataset.pet = "custom";
    const image = sheetImageUrl(custom);
    // Keep the previous image alive until its replacement is assigned.
    sprite.style.backgroundImage = `url(${JSON.stringify(image)})`;
    releaseSheetObjectUrl();
    if (image !== custom) sheetObjectUrl = image;
    void measureArtwork();
  }

  /* ── Where it stands, and where the tray goes ───────────────────────────
   *
   * On the desktop the document is exactly the working area of the screen, so
   * `window.innerWidth` is the screen and the pet bounces off its edges. In
   * Antigravity's window it is the window. Nothing here has to know which.
   *
   * Codex reserves 8 px under the pet and nothing at the sides: yf, main 11518,
   * is `{ top: 8, right: 28, bottom: 8, left: 0 }`, and only `bottom` reaches the
   * anchor clamp — Ff (main 11723) is
   *
   *   x: Vf(e.x, t.x, t.x + t.width  - e.width)
   *   y: Vf(e.y, t.y, t.y + t.height - e.height - yf.bottom - (n ? Cf : 0))
   *
   * where the extra Cf (32) is the tray caption's room and is not ours.
   */

  const ANCHOR_BOTTOM_RESERVE = 8;

  // Deliberately unclamped: Ff does not floor these at zero, so a pet wider or
  // taller than the space it is in hands clampAnchor an inverted range, which is
  // the case Vf centres. Flooring them here would pin it to the top-left instead.
  const maxX = () => window.innerWidth - width;
  const maxY = () => window.innerHeight - height - ANCHOR_BOTTOM_RESERVE;

  /**
   * Vf, main 11767, verbatim:
   *
   *   function Vf(e, t, n) {
   *     return t > n ? Math.round((t + n) / 2) : Math.min(Math.max(Math.round(e), t), n);
   *   }
   *
   * Two things in it matter. It **rounds**, so the applied position is always a
   * whole pixel — which is what keeps a pixelated sprite from crawling as it
   * slides. And when the range inverts, because the pet is wider or taller than
   * the space it is being clamped into, it centres in that impossible range
   * rather than picking an edge.
   */
  const clampAnchor = (value, low, high) =>
    low > high ? Math.round((low + high) / 2) : Math.min(Math.max(Math.round(value), low), high);

  /** Proximity reveals the quick-chat controls; the corner badge stays visible. */
  const cluster = () => nearby;

  /**
   * Lays out the cluster, the tray and the chat pill around wherever the pet is.
   *
   * The tray and quick chat share a vertical column. frame 4867 stacks them in
   * a `flex flex-col items-center
   * gap-2` and picks the order from isTrayAboveMascot — composer first when the
   * column is above the mascot, last when it is below — so the activity stack is
   * always the member touching the pet and the composer is always on the far side
   * of it. The column centers on the pet when there is room, and shifts inward
   * at a screen edge without changing the pet's position.
   *
   * Where the column starts is Jt(): under the pet, or under the open cluster when
   * that is what is showing, flipping above when the whole column would run past
   * the bottom of the screen. How wide it is is Hr(): the widest pill's own
   * measured text, which is the tray's whole coordinate space.
   *
   * The tray's height is the one number the stylesheet cannot work out for itself:
   * cbe()'s pile height while the stack is shut, and `min(208, contentHeight)`
   * once it is open.
   */
  function layout() {
    /*
     * The activity width is measured — page 2191 hands the stack a
     * `viewportRect` of `{height: 208, left: 0, top: 0, width: Hr().width}` and
     * fbe() gives every row `left: viewportRect.left` and `width: viewportRect.width`,
     * independently of the quick-chat pill's 344px width.
     */
    const room = Math.max(0, window.innerWidth - VIEWPORT_INSET * 2);
    const trayWidth = Math.min(cardWidth(), room);
    const chatWidth = Math.min(CHAT_WIDTH, Math.max(0, window.innerWidth - CHAT_VIEWPORT_INSET));

    const trayHeight = stackExpanded
      ? Math.min(STACK_VIEWPORT_HEIGHT, contentHeight())
      : pileHeight(entries.length, entries[0] === undefined ? CARD_HEIGHT : heightOf(entries[0].key));

    // Which members the column actually has. A tray with nothing to draw is not
    // one of them, and that is what lets the pill sit directly under the pet when
    // no thread is running — Codex renders the stack only when it has items.
    const trayShown = tray.dataset.petTray === "open";
    const monShown = !monitor.hidden;
    const monWidth = config.monitorCompact === true ? Math.min(260, room) : Math.min(MONITOR_WIDTH, room);
    const monHeight = monShown ? Math.max(32, monitor.offsetHeight || (config.monitorCompact === true ? 34 : 176)) : 0;

    const column = [];
    if (monShown) column.push({ kind: "monitor", size: monHeight });
    if (trayShown) column.push({ kind: "tray", size: trayHeight });
    if (chatOpen) column.push({ kind: "chat", size: CHAT_HEIGHT });
    const columnHeight = column.reduce((sum, member, index) => sum + member.size + (index > 0 ? COLUMN_GAP : 0), 0);

    // Each surface fits its own width at the edge. Using the 344px composer's
    // width for the tray leaves short cards stranded well inside the screen.
    // Their resting centers agree wherever there is room around the artwork.
    const artworkOffset = Math.round(width * (artworkCenter - 0.5));
    const centerX = x + width / 2 + artworkOffset;
    const fitCenter = (size, margin) => {
      const inset = Math.min(margin, Math.max(0, (window.innerWidth - size) / 2));
      return Math.min(Math.max(centerX, inset + size / 2), window.innerWidth - inset - size / 2);
    };
    const trayCentreX = fitCenter(trayWidth, VIEWPORT_INSET);
    const chatCentreX = fitCenter(chatWidth, CHAT_VIEWPORT_INSET / 2);
    const monCentreX = fitCenter(monWidth, VIEWPORT_INSET);

    const below = y + height + GAP_BELOW;
    // Jt(): the test is against the bottom of the screen, and a flipped column
    // hangs off the pet's own top rather than the cluster's.
    const flipped = below + columnHeight > window.innerHeight;
    const columnTop = flipped ? Math.max(VIEWPORT_INSET, y - columnHeight - GAP_BELOW) : below;
    // isTrayAboveMascot. The badge's chevron reads it: `f.placement.startsWith
    // ('bottom') && 'rotate-180'` (frame 3888), so it always points at the mascot.
    pet.dataset.petTrayAbove = flipped ? "true" : "false";

    // Walk it in order and give each member its top. Reversing the list is the
    // whole of isTrayAboveMascot: the stack ends up adjacent to the pet either
    // way, because the pet is at whichever end of the column it was flipped to.
    let cursor = columnTop;
    let trayTop = columnTop;
    let chatTop = columnTop;
    let monTop = columnTop;
    for (const member of flipped ? [...column].reverse() : column) {
      if (member.kind === "tray") trayTop = cursor;
      else if (member.kind === "monitor") monTop = cursor;
      else chatTop = cursor;
      cursor += member.size + COLUMN_GAP;
    }

    tray.style.setProperty("--pet-tray-x", `${trayCentreX}px`);
    tray.style.setProperty("--pet-tray-y", `${trayTop}px`);
    tray.style.setProperty("--pet-tray-width", `${trayWidth}px`);
    tray.style.setProperty("--pet-tray-height", `${trayHeight}px`);

    chat.style.setProperty("--pet-chat-x", `${chatCentreX}px`);
    chat.style.setProperty("--pet-chat-y", `${chatTop}px`);
    chat.style.setProperty("--pet-chat-width", `${chatWidth}px`);

    monitor.style.setProperty("--amd-mon-x", `${monCentreX}px`);
    monitor.style.setProperty("--amd-mon-y", `${monTop}px`);
    if (config.monitorCompact !== true) {
      monitor.style.setProperty("--amd-mon-width", `${monWidth}px`);
    }

    // Kept for the hit-test filter, which needs to know where the cards ended up
    // without measuring them. Padded by the 12 px the dismiss button and the
    // shadows hang outside the box.
    trayRect = {
      left: trayCentreX - trayWidth / 2 - 12,
      top: trayTop - 12,
      right: trayCentreX + trayWidth / 2 + 12,
      bottom: trayTop + trayHeight + 12
    };

    chatRect = {
      left: chatCentreX - chatWidth / 2,
      top: chatTop,
      right: chatCentreX + chatWidth / 2,
      bottom: chatTop + CHAT_HEIGHT
    };

    monitorRect = {
      left: monCentreX - monWidth / 2 - 6,
      top: monTop - 6,
      right: monCentreX + monWidth / 2 + 6,
      bottom: monTop + monHeight + 6
    };
  }

  function place(nextX, nextY) {
    const clampedX = clampAnchor(nextX, 0, maxX());
    const clampedY = clampAnchor(nextY, 0, maxY());
    if (typeof rigState !== "undefined" && rigState) {
      if (clampedX > x + 0.35) rigState.facing = 1;
      else if (clampedX < x - 0.35) rigState.facing = -1;
    }
    x = clampedX;
    y = clampedY;
    pet.style.left = `${x}px`;
    pet.style.top = `${y}px`;
    layout();
    // The direction is measured from the pet's own centre, so moving the pet
    // changes it even with the cursor still. Codex recomputes on the mascot rect
    // as well as the pointer — frame 3812 memoises Rt on [avatar, point, rect].
    paint();
  }

  const report = () => host.send({ t: "at", x, y });

  function applySize() {
    width = clampWidth(config.size);
    height = Math.round((width * SHEET.cellHeight) / SHEET.cellWidth);
    pet.style.setProperty("--pet-width", `${width}px`);
    // A pet that just grew may no longer fit where it was standing.
    place(x, y);
  }

  /* ── Playing the animation ──────────────────────────────────────────────*/

  /**
   * Which state wins. Codex's order is transient, then hover, then the status; a
   * forced state is put above all three because the point of it is to hold still
   * while being looked at, and looking at it means putting a cursor near it.
   */
  function effectiveState() {
    if (config.force !== "auto" && STATES[config.force]) return config.force;
    if (transient !== null) return transient;
    return hovering ? "jumping" : statusState;
  }

  /**
   * The point the pet should be facing, or null when it should be showing its own
   * animation instead.
   *
   * frame 3805's `w?.caretPoint ?? Re`, with the one source Antigravity has in place
   * of Codex's two: the caret in the composer. There is no computer use here to
   * supply the second, and the mouse is not a source in Codex, so it is not one
   * here either.
   */
  function lookPoint() {
    return replyState === null ? null : caretAt;
  }

  /**
   * The direction the pet should be facing right now, or null when it should be
   * showing its own animation instead.
   *
   * Derived rather than stored, so a state that starts looking picks the
   * direction up at once instead of waiting for the point to move again. The
   * rect is built from the position already known rather than measured, which
   * keeps a cursor crossing the screen from forcing a layout on every event.
   */
  function currentLookFrame() {
    if (drag !== null) return null; // A hand on the pet is not something to look at.
    if (!LOOKING_STATES.has(playing)) return null;
    const point = lookPoint();
    if (point === null) return null;
    return lookFrameFor({ left: x, top: y, width, height }, point);
  }

  function paint() {
    const look = currentLookFrame();

    if (look !== null) {
      // The shipped effect returns before it ever starts a timer when it has a
      // look frame — assets 116-124. So a pet facing the cursor is a still: the
      // sequence is not running underneath the pose, it is not running at all.
      looking = true;
      clearTimeout(frameTimer);
      frameTimer = undefined;
      sprite.style.backgroundPosition = backgroundPositionFor(look);
      return;
    }

    // lookFrame is one of that effect's dependencies, so losing it tears the
    // whole thing down and sets it up again: the animation begins at its first
    // frame rather than resuming wherever a timer would have got to. Which is
    // the difference between a pet that goes back to what it was doing and one
    // that starts doing it.
    if (looking) {
      looking = false;
      rebuild();
      return;
    }

    const frame = sequence.frames[frameIndex];
    if (frame) sprite.style.backgroundPosition = backgroundPositionFor(frame);
  }

  function schedule() {
    clearTimeout(frameTimer);
    frameTimer = undefined;
    if (looking) return;

    const frame = sequence.frames[frameIndex];
    // One frame is a picture, which is what reduced motion asks for.
    if (!frame || sequence.frames.length < 2) return;

    frameTimer = setTimeout(() => {
      const next = frameIndex + 1;
      if (next < sequence.frames.length) frameIndex = next;
      else if (sequence.loopStartIndex !== null) frameIndex = sequence.loopStartIndex;
      else return; // Nothing to loop back to; the last frame is held.
      paint();
      schedule();
    }, frame.frameDurationMs);
  }

  function rebuild() {
    sequence = buildSequence(playing, reducedMotion.matches);
    frameIndex = 0;
    paint();
    schedule();
  }

  /** Starts the winning state, and only if it is not the one already running. */
  function refresh() {
    const next = effectiveState();
    if (next === playing) return;
    playing = next;
    pet.dataset.petState = next;
    rebuild();
    host.send({ t: "playing", state: next });
  }

  /* ── The indicator ──────────────────────────────────────────────────────
   *
   * avatar-mascot-button's standard presentation: a 24px glass disc, defaulting
   * to top-end. Its contents remain visible independently of pointer proximity.
   *
   * What is *on* the disc is the part that is easy to get wrong. Frame 3868-3952 is
   * one if/else over the same variable, and the number is only ever the second of
   * the two branches:
   *
   * - pills out (`_e && wt && F != null`): an icon-only chevron, labelled `Collapse
   *   activity stack` while the stack is open and `Hide activity` otherwise, with
   *   `rotate-180` when the tray sits below the mascot. Its click is onHideActivity-
   *   Pills. No number.
   * - pills stashed (`_e && ie != null && Ve && !le`): a glassy badge whose content
   *   is `S.length` and whose label is `Show activity, N items`. Its click is
   *   onShowActivityPills.
   *
   * So the count is not a running tally that sits on the pet — it is what the way
   * back looks like once the pills have been put away. Both branches need at least
   * one notification, which is the third state: with nothing to say there is no
   * badge. A new badge enters from {opacity: 0, scale: 0.7, y: 3}; the standard
   * presentation removes it immediately when its last notification disappears.
   */
  function enterBadge() {
    if (reducedMotion.matches || typeof badge.animate !== "function") return;
    // Codex's badge spring: damping 20, mass .7, stiffness 420, zero velocity.
    const decay = 20 / (2 * 0.7);
    const frequency = Math.sqrt(420 / 0.7 - decay * decay);
    const frames = [];
    let elapsed = 0;
    for (; elapsed <= 1000; elapsed += 1000 / 120) {
      const seconds = elapsed / 1000;
      const envelope = Math.exp(-decay * seconds);
      const displacement = envelope * (Math.cos(frequency * seconds) + decay / frequency * Math.sin(frequency * seconds));
      const velocity = envelope * (420 / 0.7) / frequency * Math.sin(frequency * seconds);
      frames.push({ opacity: 1 - displacement, transform: `translateY(${3 * displacement}px) scale(${1 - 0.3 * displacement})` });
      if (Math.abs(3 * displacement) < 0.005 && Math.abs(3 * velocity) < 0.01) break;
    }
    frames[frames.length - 1] = { opacity: 1, transform: "translateY(0px) scale(1)" };
    badgeAnimation = badge.animate(frames, { duration: elapsed, easing: "linear" });
  }

  function renderBadge() {
    const level = LEVELS[entries[0]?.status] ?? LEVELS.idle;
    pet.dataset.petTone = level.tone;
    tray.dataset.petTone = level.tone;

    const count = entries.length;
    const kind = stashed ? "count" : "chevron";
    pet.dataset.petBadgeKind = kind;
    badgeCount.textContent = kind === "count" && count > 0 ? String(count) : "";
    const label =
      count === 0
        ? ""
        : kind === "count"
          ? `Hiện hoạt động (${count} mục)`
          : stackExpanded && count > 1
            ? "Thu gọn danh sách hoạt động"
            : "Ẩn hoạt động";

    badge.setAttribute("aria-label", label);
    pet.dataset.petBadgeCorner = badgeCorner;
    const visible = config.activity !== false && count > 0;
    pet.dataset.petBadge = visible ? "visible" : "hidden";
    badge.hidden = !visible;
    badge.disabled = !visible;
    if (visible && !badgeVisible) enterBadge();
    else if (!visible) badgeAnimation?.cancel();
    badgeVisible = visible;
  }

  /* ── The activity stack ─────────────────────────────────────────────────
   *
   * fbe() has two branches and the page picks between them, so this does too.
   *
   * A pile is one card with two empty backings behind it. An open stack is a 208
   * px window onto the whole list, each card `54 + 8` below the last and shifted
   * by whatever has been scrolled, with `zIndex = items.length - index` keeping
   * the top one on top. Eight cards exist; the list behind them can be any length.
   */

  /** The two strings one entry puts on its card, whole. */
  function copyOf(entry) {
    const level = LEVELS[entry.status] ?? LEVELS.idle;
    const own = (typeof entry.subtitle === "string" ? entry.subtitle : "").trim();
    return {
      level,
      title: (typeof entry.title === "string" ? entry.title : "").trim(),
      body: own.length > 0 ? own : level.body
    };
  }

  /**
   * frame 2818: qr(), whether the body folds up onto the title's line.
   *
   * `kind !== 'activity' && waitingRequest == null && title.length <= 20 &&
   * subtitle.length > 40`. Every card here is a session notification — Ei() builds
   * them with `kind: 'session'` — so the kind term is always true. The waiting term
   * is not: a card that is asking a question keeps its two lines, because the
   * question is the point of it.
   */
  const inlineFold = (entry, title, body) =>
    entry.status !== "waiting" && title.length <= INLINE_TITLE_MAX && body.length > INLINE_BODY_MIN;

  /**
   * page 1160: Hr(), how wide the pills are.
   *
   * Codex measures rather than guesses, and measures once for the whole tray: every
   * pill is as wide as the widest of them, so the stack has one edge rather than a
   * ragged one. Each pill's text is its title at 13px bold plus, if the body folds
   * up onto that line, `•` and the body at 13px regular and the 12 px the separator's
   * margins take — or, if it does not fold, whichever of the two lines is wider. A
   * card that is neither running nor waiting adds 45 px for the controls it shows.
   *
   * The tray and its card text declare the same font family. Reading it from the
   * tray also works before a card is visible; the blank desktop document's body
   * would otherwise supply Times New Roman. With no canvas — Hr()'s `t ==
   * null` — the answer is the 315 ceiling, which is what it was before any of this.
   */
  let widthContext;
  let widthKey = null;
  let widthValue = CARD_WIDTH;

  /** Ur(): the signature that says a re-measure is worth doing. This runs on a poll. */
  const widthSignature = () =>
    JSON.stringify(entries.map((entry) => [entry.key, entry.status, entry.title, entry.subtitle]));

  function cardWidth() {
    const family = window.getComputedStyle(tray).fontFamily || FALLBACK_FAMILY;
    const key = `${family}|${widthSignature()}`;
    if (key !== widthKey) {
      widthKey = key;
      widthValue = measureCards(family);
    }
    return widthValue;
  }

  function measureCards(family) {
    if (widthContext === undefined) {
      widthContext = document.createElement("canvas").getContext("2d") ?? null;
    }
    if (widthContext === null || entries.length === 0) return CARD_WIDTH;

    let widest = 0;
    for (const entry of entries) {
      const { level, title, body } = copyOf(entry);

      widthContext.font = `700 13px ${family}`;
      let text = widthContext.measureText(title).width;

      widthContext.font = `400 13px ${family}`;
      if (inlineFold(entry, title, body)) {
        text += widthContext.measureText(`•${body}`).width + INLINE_SEPARATOR_GAP;
      } else {
        text = Math.max(text, widthContext.measureText(body).width);
      }

      if (!level.loading && entry.status !== "waiting") text += CONTROL_ROOM;
      widest = Math.max(widest, text);
    }
    return Math.min(CARD_WIDTH, Math.max(CARD_MIN_WIDTH, Math.ceil(widest + CARD_SIDE_SPACING * 2)));
  }

  /**
   * What each card actually came out at, keyed by thread.
   *
   * Codex does not assume its rows are 54 px — it measures them. Every row root
   * carries `"data-avatar-overlay-measure": "notification-tray-row"` (frame 3144)
   * and the height that comes back is what fbe() lays out with, which is why
   * `fbe` sums `t.reduce((e, t) => e + t.height, 0)` rather than multiplying by a
   * constant. The pill is `min-h-[54px]` with no height, so 54 is the floor and
   * not the answer; a card whose text needs a second line is 54 + 17 and the one
   * behind it has to be moved down, or it gets painted over — which is exactly
   * the bleed. This map is that measurement, and CARD_HEIGHT is only the value to
   * lay out with before the first one has been taken.
   */
  const heights = new Map();
  const heightOf = (key) => heights.get(key) ?? CARD_HEIGHT;
  /** The shape the map was last filled against; see renderTray for what is in it. */
  let heightKey = null;

  /** gbe(): how tall the whole list is, every card's own height plus the gaps. */
  const contentHeight = () => {
    const total = entries.length;
    if (total === 0) return 0;
    let sum = (total - 1) * STACK_GAP;
    for (const entry of entries) sum += heightOf(entry.key);
    return sum;
  };

  /** dbe(): a scroll offset is only ever as far as there is something to scroll. */
  const clampScroll = (value) =>
    Math.min(Math.max(0, contentHeight() - STACK_VIEWPORT_HEIGHT), Math.max(0, value));

  /**
   * app-initial 21957: which entries an open stack draws, and where each one goes.
   *
   * Every entry gets a top, and fbe() walks the list to find it: a cursor starts
   * at `viewport.top - scrollOffset` and each row advances it by its own height
   * plus gbe(8). The ones nobody can see are placed too, because their tops are
   * precisely what puts them outside the window. Up to eight entries fbe() draws
   * the lot without filtering anything; past eight it keeps whatever overlaps the
   * viewport grown by 56 px of overscan, tops that set back up to eight with the
   * excluded entries nearest the window, and hands entry i the pool card at
   * a bounded pool of eight. This renderer keeps each drawn entry's element by
   * key, so a notification reorder also preserves its reply selection and focus.
   *
   * The window can never be more than seven long: 208 px of viewport plus 56 px of
   * overscan either side is 320, and a card's pitch is at least 54 + 8. Codex
   * asserts this outright — `throw Error("Activity stack overscan exceeds its
   * bounded slot pool")` at 21980 — and the floor under a card's height is what
   * makes the assertion safe.
   */
  function windowed() {
    let cursor = -clampScroll(scrollOffset);
    const placed = entries.map((entry, index) => {
      const height = heightOf(entry.key);
      const top = cursor;
      cursor += height + STACK_GAP;
      return { entry, index, top, height };
    });
    if (placed.length <= STACK_SLOTS) return placed;

    const viewport = Math.min(STACK_VIEWPORT_HEIGHT, contentHeight());
    const low = -STACK_OVERSCAN;
    const high = viewport + STACK_OVERSCAN;
    const drawn = placed.filter((slot) => slot.top < high && slot.top + slot.height > low);

    if (drawn.length < STACK_SLOTS) {
      // How far outside the window it fell, so the nearest are taken first.
      const away = (slot) => (slot.top >= high ? slot.top - high : low - (slot.top + slot.height));
      const inside = new Set(drawn.map((slot) => slot.index));
      drawn.push(
        ...placed
          .filter((slot) => !inside.has(slot.index))
          .sort((a, b) => away(a) - away(b) || a.index - b.index)
          .slice(0, STACK_SLOTS - drawn.length)
      );
      drawn.sort((a, b) => a.index - b.index);
    }
    return drawn.slice(0, STACK_SLOTS);
  }

  function say(into, className, text) {
    const span = make("span", className ? `bettergravity-pet-card__${className}` : "", into);
    span.textContent = text;
    return span;
  }

  /**
   * Writes one entry onto one card.
   *
   * Kr() is worth restating: the level's label is *not* card text. What the card
   * shows is the thread's title and, under it, its own body or the level's
   * fallback — Thinking, Needs input, Blocked, Ready. qr() folds the body up onto
   * the title's line when the title is short and the body long, and that folded
   * form is the one that goes secondary and clamps to two lines.
   */
  function writeCard(card, entry) {
    const { level, title, body } = copyOf(entry);
    const inline = inlineFold(entry, title, body);

    const root = card.root;
    root.hidden = false;
    root.dataset.petKey = entry.key;
    root.dataset.petTone = level.tone;
    root.dataset.petInline = inline ? "true" : "false";
    root.dataset.petHovered = hoveredKey === entry.key ? "true" : "false";
    // A single card is not a collapsed stack (native-frame 3822).
    root.dataset.petCollapsed = !stackExpanded && entries.length > 1 ? "true" : "false";
    // Inert under aria-hidden, but this is where Codex keeps the level's name and
    // the only place it belongs.
    root.setAttribute("aria-label", `${level.label} · ${title}`);

    /*
     * Which controls this card has, and therefore how much of its right-hand side
     * is spoken for. Ui() builds the pill's own class list out of exactly three
     * questions (frame 6047): loading, waiting on a request, and one control
     * instead of two. A card with no controls at all answers no to all three and
     * keeps the base padding — the status box is still over there — but `ke` is
     * false, so the text that runs under it is not faded out.
     */
    const controls = level.controls ?? (level.tone === "success" ? "success" : "default");
    root.dataset.petPill = level.loading ? "loading" : controls === "none" ? "none" : "default";
    root.dataset.petControlsVisible = controls !== "none" &&
      (replyState?.key === entry.key || ((stackExpanded || entries.length === 1) && hoveredKey === entry.key))
      ? "true" : "false";

    card.text.textContent = "";
    if (inline) {
      say(card.text, "title", title);
      say(card.text, "separator", "•");
      say(card.text, "subtitle", body);
      card.body.textContent = "";
    } else {
      card.text.textContent = title;
      card.body.textContent = body;
    }
    card.text.dataset.petLoading = level.loading ? "true" : "false";

    // na() returns null for the spinner, so a running card's status box is empty
    // and the shimmer on its text is the whole indication. Only re-parse the
    // glyph when it actually changes; this runs on every poll.
    if (card.status.dataset.petStatus !== level.icon) {
      card.status.dataset.petStatus = level.icon;
      card.status.querySelector("svg")?.remove();
      const glyph = ICONS[level.icon] ?? "";
      if (glyph.length > 0) card.status.insertAdjacentHTML("beforeend", glyph);
    }
    card.statusDisc.hidden = level.icon !== "check-circle";

    card.controls.dataset.petControls = controls;
    card.reply.hidden = controls !== "default";
    card.stop.hidden = controls !== "default";
    card.dismiss.hidden = controls !== "success";
    // Oe: stop is enabled only on a card that is actually running.
    card.stop.setAttribute("aria-hidden", level.loading ? "false" : "true");
    syncReply(card, entry);
  }

  /**
   * Where one card sits, which is the only thing about it that a measurement can
   * change. Kept apart from writeCard so a second pass can move a card without
   * touching a word of what it says.
   *
   * zIndex is `items.length - index` (21995), so the front of the list is on top
   * and a card that has been scrolled under the one above it stays under it.
   */
  function placeCard(card, slot, total) {
    const root = card.root;
    if (stackExpanded) {
      delete root.dataset.petSlot;
      root.style.setProperty("--pet-card-y", `${slot.top}px`);
      root.style.setProperty("--pet-card-z", String(total - slot.index));
    } else {
      root.dataset.petSlot = "0";
      root.style.removeProperty("--pet-card-y");
      root.style.removeProperty("--pet-card-z");
    }
  }

  /**
   * What the cards came out at, read back in one batch.
   *
   * offsetHeight and not getBoundingClientRect: a collapsed backing is drawn
   * through a transform, and the rect would report the scaled box while what the
   * ladder is built from is the unscaled one. Every read happens after every
   * write in the same pass, so this costs one forced layout rather than one per
   * card — and it is a layout of the whole host document, which is why the caller
   * only asks when something that could change a height has changed.
   *
   * A card with no box at all reports 0, which is not a measurement. That happens
   * before the stylesheet has landed, and `blind` is how the caller knows not to
   * write the attempt down as done.
   *
   * @returns `moved` if a card is a different height than the pass assumed,
   *   `blind` if nothing could be measured, `same` otherwise
   */
  function measureHeights(drawn) {
    if (drawn.length === 0) return "same";
    let moved = false;
    let read = false;
    for (const slot of drawn) {
      const measured = cardFor(slot.entry.key)?.root.offsetHeight ?? 0;
      if (measured <= 0) continue;
      read = true;
      const height = Math.max(CARD_HEIGHT, Math.ceil(measured));
      if (heights.get(slot.entry.key) === height) continue;
      heights.set(slot.entry.key, height);
      moved = true;
    }
    return read ? (moved ? "moved" : "same") : "blind";
  }

  /**
   * One pass of the stack: work out which entries are on screen, write them, and
   * put them where they go.
   *
   * @returns the slots it drew
   */
  function paintCards(total) {
    // A pile draws the front entry and nothing else, because fbe()'s collapsed
    // branch gives everything behind it a zero-height content rect.
    const drawn =
      total === 0
        ? []
        : stackExpanded
          ? windowed()
          : [{ entry: entries[0], index: 0, top: 0, height: heightOf(entries[0].key) }];

    // Anything the pointer was on that is no longer drawn cannot stay hovered,
    // and writeCard reads that, so it has to be settled first.
    if (hoveredKey !== null && !drawn.some((slot) => slot.entry.key === hoveredKey)) hoveredKey = null;

    const wanted = new Set(drawn.map((slot) => slot.entry.key));
    const used = new Set();
    for (const slot of drawn) {
      const card = cardFor(slot.entry.key) ??
        cards.find((candidate) => !wanted.has(candidate.root.dataset.petKey) && !used.has(candidate)) ??
        cardAt(cards.length);
      if (card.root.dataset.petKey !== slot.entry.key && document.activeElement === card.replyInput) {
        card.replyInput.blur();
      }
      if (card.root.dataset.petKey !== slot.entry.key) {
        card.replyMotion = null;
        card.replyTargetHeight = 0;
        card.replyBox.style.height = "0px";
        card.replyBox.style.marginBottom = "0px";
      }
      used.add(card);
      writeCard(card, slot.entry);
      placeCard(card, slot, total);
    }
    for (const card of cards) {
      if (used.has(card)) continue;
      if (document.activeElement === card.replyInput) card.replyInput.blur();
      card.root.hidden = true;
      card.root.dataset.petHovered = "false";
    }
    return drawn;
  }

  function renderTray() {
    const total = entries.length;

    // Bi()'s `hasNotifications`: what the pill offers to do depends on whether
    // there is anything in the tray under it.
    chatInput.placeholder = total > 0 ? "Start new chat" : "Ask";

    tray.dataset.petStack = stackExpanded ? "expanded" : "collapsed";

    // A measurement belongs to a thread, so a thread that has gone takes its own
    // with it rather than sizing whatever entry inherits its slot.
    for (const key of [...heights.keys()]) {
      if (!entries.some((entry) => entry.key === key)) heights.delete(key);
    }

    if (replyState !== null && !entries.some((entry) => entry.key === replyState.key)) closeReply();

    /*
     * Draw, measure, and draw again if the measurement moved anything.
     *
     * Two passes at most, and the second is not a guess: it lays out against
     * heights read off the very text the first pass wrote, and writing the same
     * text again cannot change them. The second pass is what a taller card needs
     * — its own top is already right, but every card below it has to come down,
     * and one of them may be pushed clean out of the window while another is
     * pulled into it, which only re-windowing can find.
     *
     * The measure itself is behind a shape check, because reading offsetHeight
     * forces a layout of the host document and this runs on every wheel tick. A
     * card's height is decided by three things — the copy in it, how wide the tray
     * is, and whether the stack is open — and cardWidth() has already worked out a
     * signature over the first of those for its own memo. A scroll changes none of
     * them, so a scroll pays nothing.
     */
    const shape = `${stackExpanded}|${cardWidth()}|${widthKey}|${replyRevision}`;
    const first = paintCards(total);
    if (shape !== heightKey) {
      const settled = measureHeights(first);
      // `blind` is the stylesheet not having landed yet. Leaving the key alone is
      // what brings the pass back on the next render.
      if (settled !== "blind") heightKey = shape;
      if (settled === "moved") paintCards(total);
    }
    if (revealReply && scrollReplyIntoView()) paintCards(total);

    // The pile's own backings, which are empty for the same reason. lbe(): all
    // three rungs are built out of `{...viewport, height: items[0].height}`, the
    // front of the *list* and not of the window, so the two behind it are that
    // card scaled — not a 54 px stand-in.
    const front = entries[0] === undefined ? CARD_HEIGHT : heightOf(entries[0].key);
    tray.style.setProperty("--pet-pile-front", `${front}px`);
    tray.style.setProperty("--pet-pile-y-1", `${rungOffset(front, RUNGS[1])}px`);
    tray.style.setProperty("--pet-pile-y-2", `${rungOffset(front, RUNGS[2])}px`);
    backings[0].hidden = stackExpanded || total < 3;
    backings[1].hidden = stackExpanded || total < 2;

    // The masked edge is whichever side has something scrolled off it.
    const visibleScrollOffset = clampScroll(scrollOffset);
    const above = visibleScrollOffset > 0;
    const belowEdge = visibleScrollOffset < contentHeight() - STACK_VIEWPORT_HEIGHT;
    if (stackExpanded && (above || belowEdge)) {
      tray.dataset.petOverflow = above && belowEdge ? "both" : above ? "top" : "bottom";
    } else delete tray.dataset.petOverflow;

    /*
     * Whether the pills are on screen at all — a question the cursor has no say in.
     *
     * Codex's gate is `wt = le && Ve` (frame 3819): `areActivityPillsVisible` and a
     * non-empty list. `le` is not a hover state and not derived from one — the page
     * reads it straight out of a persisted setting, `dt = z(wa) ?? b(Ca, !0)` (page
     * 2049), and the only writers are the badge's two branches. The status pill is
     * the point of the whole feature, so it hangs under the mascot for as long as
     * there is something to say. Proximity adds the cluster, the card controls and
     * the quick chat on top; it takes none of this away.
     */
    // Codex only resets expansion on an explicit collapse or hide/show action.
    // An empty notification snapshot must not collapse a list that was open.
    const open = config.activity && !stashed && total > 0;
    tray.dataset.petTray = open ? "open" : "closed";
    tray.setAttribute("aria-hidden", String(!open));
    tray.inert = !open;
  }

  /** Everything that depends on the activity list, in the order it depends on it. */
  function renderActivity() {
    statusState = working ? "running" : (LEVELS[entries[0]?.status] ?? LEVELS.idle).mascot;
    renderBadge();
    renderTray();
    layout();
    refresh();
  }

  /* ── Which pixels belong to the pet ─────────────────────────────────────
   *
   * On the desktop the window covers the whole working area, so it has to be a
   * hole everywhere the pet is not. The main process keeps it click-through with
   * `setIgnoreMouseEvents(true, { forward: true })`, and the forwarding is what
   * makes this possible at all: mouse moves still reach the document while it is
   * ignoring the mouse, so the surface can ask what is under the cursor and turn
   * the window solid for exactly those pixels. `data-pet-hit` marks them.
   *
   * elementFromPoint is a real hit test — it respects the cards' corner radii —
   * but it is also the one thing here that can force a layout, and in
   * Antigravity's window the document under the cursor is the whole editor. So it
   * only runs when the cursor is already inside one of the boxes below: the pet
   * plus the 56 px the proximity test itself reaches, the tray while it is open,
   * and the chat pill while it is out. A cursor anywhere else costs nothing.
   */

  const inRect = (rect, px, py) =>
    px >= rect.left && px <= rect.right && py >= rect.top && py <= rect.bottom;

  function near(px, py) {
    if (menuOpen) return true;
    if (
      px >= x - PROXIMITY_EXIT_PX &&
      px <= x + width + PROXIMITY_EXIT_PX &&
      py >= y - PROXIMITY_EXIT_PX &&
      py <= y + height + PROXIMITY_EXIT_PX
    ) {
      return true;
    }
    if (!monitor.hidden && inRect(monitorRect, px, py)) return true;
    if (tray.dataset.petTray === "open" && inRect(trayRect, px, py)) return true;
    return chatOpen && inRect(chatRect, px, py);
  }

  /** Whatever part of the pet the cursor is on, or null. */
  function hitAt(px, py) {
    if (!near(px, py)) return null;
    const element = document.elementFromPoint(px, py);
    return element === null ? null : element.closest("[data-pet-hit]");
  }

  /**
   * How far the cursor is from the pet, measured to the nearest point of its box
   * and so zero while it is on it.
   *
   * This is what pet-pointer-proximity-changed is reporting. It is the pet's own
   * rect and nothing else's: the cards the pet has put on screen do not enlarge
   * it, which is why being over one of them counts separately below.
   */
  function distanceTo(px, py) {
    const dx = Math.max(x - px, 0, px - (x + width));
    const dy = Math.max(y - py, 0, py - (y + height));
    return Math.hypot(dx, dy);
  }

  /**
   * Opens or closes the cluster, with the hysteresis and the delay Codex uses.
   *
   * 40 px in, 56 px out, so a cursor resting on the boundary cannot make it
   * flicker; and leaving waits compactDismissDelayMs, so crossing the gap between
   * the pet and its own cards — or reaching past one control to another — does
   * not shut everything on the way.
   *
   * @returns whether anything needs redrawing now
   */
  function setNearby(next) {
    // A caret in either editor pins everything open. Codex's 300 ms is there to
    // forgive a cursor crossing a gap, not to take a half-typed question away.
    if (next || isPetEditor(document.activeElement)) {
      clearTimeout(dismissTimer);
      dismissTimer = undefined;
      if (nearby) return false;
      nearby = true;
      return true;
    }

    if (!nearby || dismissTimer !== undefined) return false;
    dismissTimer = setTimeout(() => {
      dismissTimer = undefined;
      nearby = false;
      chatOpen = false;
      hoveredKey = null;
      renderCluster();
    }, DISMISS_DELAY_MS);
    return false;
  }

  /** Everything the cluster's own state decides, in the order it decides it. */
  function renderCluster() {
    pet.dataset.petCluster = nearby ? "open" : "closed";
    chat.dataset.petChat = chatOpen ? "open" : "closed";
    renderBadge();
    renderTray();
    layout();
    refresh();
  }

  /**
   * Everything that follows the cursor: the window's own solidity, how near the
   * pet the pointer is, which card it is over, and which way the pet is looking.
   *
   * A held pet or badge keeps the window solid whatever the hit test says. A hand can
   * leave the sprite between two moves, and going click-through there would drop
   * the drag on the floor.
   */
  function updatePointer(px, py) {
    pointerAt = { x: px, y: py };

    const hit = drag !== null ? pet : badgeDrag !== null ? badge : hitAt(px, py);
    if (desktop) host.setInteractive(menuOpen || hit !== null);

    // Over the pet's own surface counts as near it however far the cursor has
    // reached down the stack, which is Ui()'s isPointerSurfaceHovered.
    const threshold = nearby ? PROXIMITY_EXIT_PX : PROXIMITY_ENTER_PX;
    let changed = setNearby(hit !== null || distanceTo(px, py) <= threshold);

    /*
     * The Ask pill's own trigger, which is not the pet's.
     *
     * Codex hangs onQuickChatPointerEnter on the tray column rather than on the
     * mascot (frame 4115), and leaves that wrapper `pointer-events-none` until
     * `Tt` — pills up with something in them, or the quick chat already out
     * (4094). So the pill comes out when the cursor reaches the cards, not when
     * it comes near the pet, and a pet with nothing to report has no way of
     * being asked anything: there is nothing there to hover.
     *
     * Nor does leaving the column put it away. onQuickChatPointerLeave starts a
     * 300 ms timer that gives up if any hit region is still hovered (3843), and
     * every part of this is a hit region — so what actually closes the pill is
     * the cluster's own dismissal, which setNearby already does.
     */
    const column = hit !== null && !["pet", "badge", "menu"].includes(hit.dataset.petHit);
    if (column && !chatOpen) {
      chatOpen = true;
      changed = true;
    }

    const over = hit !== null && hit.dataset.petHit === "pet";
    if (over !== hovering) {
      hovering = over;
      changed = true;
    }

    const key = hit?.closest("[data-pet-key]")?.dataset.petKey ?? null;
    if (key !== hoveredKey) {
      hoveredKey = key;
      changed = true;
    }

    if (changed) renderCluster();
    paint();
  }

  /** The cursor has left for somewhere this document cannot see. */
  function forgetPointer() {
    if (pointerAt === null && !nearby && !hovering) return;
    pointerAt = null;
    hovering = false;
    setNearby(false);
    renderCluster();
    if (desktop && drag === null && badgeDrag === null) host.setInteractive(menuOpen);
    paint();
  }

  function closePetMenu(restoreFocus = false) {
    if (!menuOpen) return;
    menuOpen = false;
    petMenu.hidden = true;
    pet.setAttribute("aria-expanded", "false");
    if (restoreFocus && menuFocus?.isConnected) menuFocus.focus({ preventScroll: true });
    if (desktop) host.setFocusable?.(isPetEditor(document.activeElement));
    if (pointerAt) updatePointer(pointerAt.x, pointerAt.y);
    else if (desktop) host.setInteractive(false);
    menuFocus = null;
  }

  function showPetMenu(point) {
    if (disposed) return;
    menuFocus = document.activeElement;
    menuOpen = true;
    const gundam = isGundamPet();
    const readAllOn = config.readAllMode !== false;
    skillPetItem.textContent = gundam ? "⚡ Tuyệt kỹ toàn màn hình: Zero Wing Nova" : "✨ Tung tuyệt kỹ toàn màn hình";
    voiceToggleItem.textContent = readAllOn
      ? "🗣️ Đọc hết mọi nội dung: Đang bật (bấm để chỉ báo khi xong)"
      : "🔔 Chỉ báo khi xong / xác nhận (bấm để bật đọc hết)";
    petMenu.hidden = false;
    pet.setAttribute("aria-expanded", "true");
    const rect = petMenu.getBoundingClientRect();
    petMenu.style.left = `${Math.max(6, Math.min(point.x, window.innerWidth - (rect.width || 240) - 6))}px`;
    petMenu.style.top = `${Math.max(6, Math.min(point.y, window.innerHeight - (rect.height || 180) - 6))}px`;
    if (desktop) {
      host.setInteractive(true);
      host.setFocusable?.(true);
    }
    skillPetItem.focus({ preventScroll: true });
  }

  on(pet, "contextmenu", event => {
    event.preventDefault();
    event.stopPropagation();
    if (drag !== null) endDrag({ pointerId: drag.pointerId }, false);
    stopMomentum();
    stopAutoAction();
    closePetMenu();
    const point = event.clientX || event.clientY ? { x: event.clientX, y: event.clientY } : { x: x + width, y: y + height / 2 };
    if (desktop) {
      menuRequest = { id: `pet-menu-${++menuSequence}`, point };
      const gundam = isGundamPet();
      const readAllOn = config.readAllMode !== false;
      const menuItems = [
        { id: "skill-pet", label: gundam ? "⚡ Tuyệt kỹ toàn màn hình: Zero Wing Nova" : "✨ Tung tuyệt kỹ toàn màn hình" },
        { id: "voice-test", label: "🗣️ Nghe thử giọng thú cưng" },
        {
          id: "voice-toggle",
          label: readAllOn
            ? "🗣️ Đọc hết mọi nội dung: Đang bật (chuyển chỉ báo khi xong)"
            : "🔔 Chỉ báo khi xong / xác nhận (bật đọc hết)"
        },
        { id: "action-pet", label: "🎭 Đổi cử chỉ ngẫu nhiên" },
        { id: "close-pet", label: "Ẩn thú cưng" }
      ];
      host.send({ type: "bettergravity:overlay-context-menu", requestId: menuRequest.id, items: menuItems });
    } else showPetMenu(point);
  });
  on(skillPetItem, "click", event => {
    event.preventDefault();
    event.stopPropagation();
    closePetMenu();
    triggerSpecialSkill(true);
  });
  on(voiceTestItem, "click", event => {
    event.preventDefault();
    event.stopPropagation();
    closePetMenu();
    speakPetEvent("greet", true);
  });
  on(voiceToggleItem, "click", event => {
    event.preventDefault();
    event.stopPropagation();
    closePetMenu();
    const nextReadAll = !(config.readAllMode !== false);
    config = { ...config, readAllMode: nextReadAll, voiceAlerts: true };
    if (!nextReadAll) {
      speechQueue.length = 0;
      isQueueSpeaking = false;
      try { window.speechSynthesis?.cancel?.(); } catch {}
    }
    renderMonitor();
    host.send({ t: "read-all-mode", enabled: nextReadAll });
    showBubble(
      nextReadAll
        ? "🗣️ Đã bật Nhân viên đọc hết mọi nội dung!"
        : "🔔 Đã tắt đọc chi tiết — chỉ báo khi xong / cần xác nhận",
      2400
    );
  });
  on(actionPetItem, "click", event => {
    event.preventDefault();
    event.stopPropagation();
    closePetMenu();
    triggerRandomAutoAction(true);
  });
  on(closePetItem, "click", event => {
    event.preventDefault();
    event.stopPropagation();
    closePetMenu();
    host.send({ t: "hide" });
  });
  on(document, "pointerdown", event => {
    if (!menuOpen || petMenu.contains(event.target)) return;
    closePetMenu();
    event.preventDefault();
    event.stopPropagation();
  }, true);
  on(petMenu, "keydown", event => {
    event.stopPropagation();
    if (["ArrowUp", "ArrowDown", "Home", "End"].includes(event.key)) {
      event.preventDefault();
      closePetItem.focus();
    } else if (event.key === "Escape" || event.key === "Tab") {
      event.preventDefault();
      closePetMenu(true);
    }
  });

  // A downloaded font can change the widest card without changing its text.
  if (document.fonts?.addEventListener) on(document.fonts, "loadingdone", () => {
    widthKey = null;
    heightKey = null;
    renderTray();
    layout();
  });

  // Follow the reply's actual animated height. A second spring on the tray or
  // its neighboring cards would lag behind it and briefly overlap their content.
  const cardResizeObserver = typeof ResizeObserver === "function" ? new ResizeObserver((changes) => {
    if (disposed) return;
    let moved = false;
    for (const change of changes) {
      const card = cards.find((candidate) => candidate.root === change.target || candidate.replyForm === change.target);
      if (!card || card.root.hidden) continue;
      if (change.target === card.replyForm) {
        if (replyState?.key === card.root.dataset.petKey) sizeReply(card);
        continue;
      }
      const measured = change.borderBoxSize?.[0]?.blockSize ?? card.root.offsetHeight;
      if (measured <= 0) continue;
      const next = Math.max(CARD_HEIGHT, Math.round(measured));
      const key = card.root.dataset.petKey;
      if (heights.get(key) === next) continue;
      heights.set(key, next);
      moved = true;
    }
    if (moved) {
      renderTray();
      layout();
    }
  }) : null;
  track(() => cardResizeObserver?.disconnect());

  // `mousemove` rather than `pointermove`, because a forwarded mouse message is
  // what Electron promises to deliver to a click-through window; pointer events
  // are for the drag, which only happens once the window is solid.
  on(document, "mousemove", (event) => updatePointer(event.clientX, event.clientY), {
    passive: true
  });
  on(document, "mouseleave", forgetPointer);
  on(window, "blur", () => {
    closePetMenu();
    if (drag !== null) endDrag({ pointerId: drag.pointerId }, false);
    if (desktop && isPetEditor(document.activeElement)) document.activeElement.blur();
    else forgetPointer();
  });

  on(reducedMotion, "change", () => {
    if (reducedMotion.matches) badgeAnimation?.cancel();
    rebuild();
    if (reducedMotion.matches && replyFrame !== undefined) {
      cancelAnimationFrame(replyFrame);
      animateReplies(performance.now());
    }
  });

  on(window, "resize", () => {
    closePetMenu();
    // Same clamp as a drag: the pet stays inside whatever the work area now is.
    place(x, y);
    report();
  });

  /* ── Picking it up ──────────────────────────────────────────────────────*/

  const sampleOf = (event) => ({ x: event.clientX, y: event.clientY, timeMs: event.timeStamp });

  /** Only the last 160 ms of a drag says anything about how hard it was thrown. */
  function prune(list) {
    const newest = list.at(-1);
    return newest == null
      ? [...list]
      : list.filter((entry) => newest.timeMs - entry.timeMs <= SAMPLE_WINDOW_MS);
  }

  /**
   * The sample at which the pointer stopped moving.
   *
   * Walks back from the newest sample through every sample within the 4 px
   * threshold of it and returns the oldest of them. Hold the pet still for a
   * moment before letting go and this lands on the first stationary sample, which
   * leaves nothing older in the window to measure against — so a deliberate
   * placement never turns into an accidental throw.
   */
  function movementEnd(list) {
    const newest = list.at(-1);
    if (newest == null) return undefined;

    let index = list.length - 1;
    while (index > 0) {
      const previous = list[index - 1];
      if (previous == null) break;
      if (Math.abs(newest.x - previous.x) >= DRAG_THRESHOLD_PX) break;
      if (Math.abs(newest.y - previous.y) >= DRAG_THRESHOLD_PX) break;
      index -= 1;
    }
    return list[index];
  }

  /**
   * How fast the pet was moving when it was let go, in pixels per second, or null
   * when the release was a placement rather than a throw.
   */
  function velocityOf(list) {
    const end = movementEnd(list);
    if (end == null) return null;
    const start = list.find((entry) => end.timeMs - entry.timeMs > 0);
    if (start == null) return null;

    const seconds = Math.max(end.timeMs - start.timeMs, MIN_SAMPLE_DT_MS) / 1000;
    const velocity = { x: (end.x - start.x) / seconds, y: (end.y - start.y) / seconds };
    const speed = Math.hypot(velocity.x, velocity.y);

    if (speed < MIN_THROW_SPEED) return null;
    if (speed <= MAX_THROW_SPEED) return velocity;

    // Faster than the ceiling: keep the direction, cap the magnitude.
    const scale = MAX_THROW_SPEED / speed;
    return { x: velocity.x * scale, y: velocity.y * scale };
  }

  /* ── Throwing it ────────────────────────────────────────────────────────*/

  function stopMomentum() {
    clearTimeout(momentumTimer);
    momentumTimer = undefined;
  }

  /**
   * Flies the pet from where it is, bouncing off the edges of the work area, until
   * it is slower than the stop speed or 900 ms have passed.
   *
   * **This is off by default, because in Codex it very nearly never runs.** The one
   * route into it is the `avatar-overlay-drag-release` message (main 55418), and the
   * release handler only sends that message when `usesOrbPhysics` is set — page 2734:
   *
   *   n.usesOrbPhysics && o != null &&
   *     K.dispatchMessage(`avatar-overlay-drag-release`, {
   *       shouldBounce: !0, velocityX: o.x * 3, velocityY: o.y * 3,
   *     });
   *
   * and `usesOrbPhysics` (page 2761) is `R && !A`, where `R` needs a live realtime
   * voice session and `A` is a feature gate. No voice call, no throw: dropping the
   * mascot in the Codex or ChatGPT app just leaves it where you let go, which is why
   * a plugin that threw it on every release felt wrong. "Throw it" turns it back on.
   *
   * Codex runs this in its main process, moving a real window across the display.
   * The arithmetic below is the same, tick for tick: advance by velocity, reverse
   * an axis that hit an edge and keep 70% of its speed, then shed friction. It is
   * a chained timeout rather than an interval because a tick that arrives late
   * should not have the next one arrive immediately behind it.
   *
   * On the desktop the edges being bounced off are the screen's, because the
   * document is the screen — which is the version Codex actually ships.
   */
  function throwPet(velocity) {
    let vx = velocity.x * THROW_MULTIPLIER;
    let vy = velocity.y * THROW_MULTIPLIER;
    if (!Number.isFinite(vx) || !Number.isFinite(vy) || (vx === 0 && vy === 0)) return;

    stopMomentum();

    const startedAt = performance.now();
    let previousAt = startedAt;

    const tick = () => {
      const now = performance.now();
      // Clamped at both ends: a backgrounded window can hand back an hour.
      const dtMs = Math.min(Math.max(0, now - previousAt), MAX_TICK_DT_MS);
      previousAt = now;

      const seconds = dtMs / 1000;
      const wantedX = x + vx * seconds;
      const wantedY = y + vy * seconds;

      place(wantedX, wantedY);

      // place() rounds and clamps to the work area and assigns the value it used,
      // so a position that came back different from the *rounded* wanted one is a
      // position that hit an edge. Codex compares the same way — main 102975 is
      // `this.anchor.x !== Math.round(h.x) && (i = n ? -i * G5 : 0)`, where the
      // anchor has been through Vf and `h` has not. Comparing against the raw
      // wanted value instead would call every single tick a bounce.
      if (x !== Math.round(wantedX)) vx = -vx * RESTITUTION;
      if (y !== Math.round(wantedY)) vy = -vy * RESTITUTION;

      const kept = FRICTION ** (dtMs / TICK_MS);
      vx *= kept;
      vy *= kept;

      if (now - startedAt >= MAX_MOMENTUM_MS || Math.hypot(vx, vy) < STOP_SPEED) {
        stopMomentum();
        report();
        // It has landed somewhere new, which may or may not be under the cursor.
        if (pointerAt !== null) updatePointer(pointerAt.x, pointerAt.y);
        refresh();
        return;
      }

      momentumTimer = setTimeout(tick, TICK_MS);
    };

    momentumTimer = setTimeout(tick, TICK_MS);
  }

  /* ── The pointer ────────────────────────────────────────────────────────
   *
   * Antigravity's shell has `-webkit-app-region: drag` on its own chrome, and a
   * press that lands inside a drag region is taken by the window manager before
   * the page ever sees a `pointerdown` — while `mousemove` keeps arriving, which
   * is exactly the shape of "the pet watches the cursor but will not be picked
   * up". The stylesheets opt every part of the pet back out with `no-drag`; this
   * end holds up the other half of the bargain.
   *
   * Capture on the document rather than bubble on the pet, and after
   * `setPointerCapture` rather than instead of it. Capture is the fast path: with
   * it, every move and release for this pointer is delivered to the pet however
   * far outside it the cursor travels. But the workbench is full of listeners that
   * call `stopPropagation`, and some of them capture the pointer themselves —
   * either one takes the release away, and a pet whose `pointerup` never arrives
   * is a pet stuck to the cursor. Listening at the document in the capture phase
   * runs us before any of them and needs no capture to have been granted.
   */

  on(pet, "pointerdown", (event) => {
    // Codex's own guard: the primary button only, and never a ctrl-press (which is
    // a right-click on macOS).
    if (event.button !== 0 || event.ctrlKey || event.isPrimary === false) return;
    // The mascot is draggable; the badge sitting on it is a button. Asking which
    // hit region the press landed in rather than testing for a `.no-drag` class
    // also means a page that happens to use that class cannot nail the pet down.
    if (!(event.target instanceof Element)) return;
    if (event.target.closest("[data-pet-hit]") !== pet) return;

    event.preventDefault();
    // Nothing in the workbench needs to know the pet was pressed, and one of the
    // things it might do about it is take the pointer.
    event.stopPropagation();
    // Best-effort: a page that has already captured this pointer makes this throw,
    // and the document-level handlers below do not need it to have worked.
    try {
      pet.setPointerCapture(event.pointerId);
    } catch {}
    stopMomentum();

    drag = {
      pointerId: event.pointerId,
      samples: [sampleOf(event)],
      x: event.clientX,
      y: event.clientY,
      grabX: event.clientX - x,
      grabY: event.clientY - y,
      hasMoved: false
    };

    transient = null;
    pet.dataset.petDragging = "true";
    tray.dataset.petDragging = "true";
    chat.dataset.petDragging = "true";
    // Keep the corner badge anchored while the mascot moves.
    renderBadge();
    // A held pet does not look around, so the pose has to come off now.
    paint();
    refresh();
    if (desktop) host.send({ type: "bettergravity:overlay-drag-state", dragging: true });
  });

  on(
    document,
    "pointermove",
    (event) => {
      if (drag === null || event.pointerId !== drag.pointerId) return;
      // A release outside the window can be missed even with document capture.
      if (event.buttons === 0) {
        endDrag(event, false);
        return;
      }

      const next = sampleOf(event);
      drag.samples = prune([...drag.samples, next]);

      const dx = next.x - drag.x;
      const dy = next.y - drag.y;
      if (Math.abs(dx) < DRAG_THRESHOLD_PX && Math.abs(dy) < DRAG_THRESHOLD_PX) return;

      drag.hasMoved = true;
      drag.x = next.x;
      drag.y = next.y;

      // Codex suppresses the running frames while its throw physics are on, because
      // in that mode the mascot is drawn as an orb with no sprite to animate — and
      // those physics are almost never on (see throwPet). Ours is always the sprite,
      // so it turns and runs the way it is being pulled.
      if (dx >= RUN_THRESHOLD_PX) transient = "running-right";
      else if (dx <= -RUN_THRESHOLD_PX) transient = "running-left";

      place(next.x - drag.grabX, next.y - drag.grabY);
      refresh();
    },
    true
  );

  /**
   * @param {boolean} released true for a real release, false for a cancelled one
   */
  function endDrag(event, released) {
    if (drag === null || event.pointerId !== drag.pointerId) return;

    const held = drag;
    drag = null;
    if (desktop) host.send({ type: "bettergravity:overlay-drag-state", dragging: false });
    // Codex clears the transient here, so the pet stops running the instant it is
    // let go and flies through the air as whatever the agent is doing.
    transient = null;

    try {
      if (pet.hasPointerCapture(event.pointerId)) pet.releasePointerCapture(event.pointerId);
    } catch {}
    delete pet.dataset.petDragging;
    delete tray.dataset.petDragging;
    delete chat.dataset.petDragging;
    renderBadge();
    refresh();

    // Cancellation is a placement, never a click or a throw. The next real
    // pointer move can re-establish hover after focus or capture was lost.
    if (!released) {
      forgetPointer();
      report();
      return;
    }

    const release = sampleOf(event);
    const samples = prune([...held.samples, release]);

    // A flick too fast to register a single accepted move still counts as a drag,
    // measured from where the press started.
    const first = held.samples[0];
    const last = release ?? held.samples.at(-1);
    const moved =
      held.hasMoved ||
      (first != null &&
        last != null &&
        (Math.abs(last.x - first.x) >= DRAG_THRESHOLD_PX ||
          Math.abs(last.y - first.y) >= DRAG_THRESHOLD_PX));

    if (released && !moved) {
      // Detect reliable double-tap on transparent overlay to unleash Gundam Fullscreen Ultimate / Special Skill
      const tapNow = performance.now();
      if (tapNow - lastTapAt < 420) {
        lastTapAt = 0;
        triggerSpecialSkill(true);
        return;
      }
      lastTapAt = tapNow;
      if (desktop) host.focusOwner?.();
      host.send({ t: "poke" });
      if (activeAutoAction === null && canRunAutonomousAction(true)) {
        triggerRandomAutoAction(true);
      }
      if (pointerAt !== null) updatePointer(pointerAt.x, pointerAt.y);
      return;
    }

    const velocity = config.bounce ? velocityOf(samples) : null;
    if (velocity !== null) throwPet(velocity);
    else {
      report();
      if (pointerAt !== null) updatePointer(pointerAt.x, pointerAt.y);
    }
  }

  on(document, "pointerup", (event) => endDrag(event, true), true);
  on(document, "pointercancel", (event) => endDrag(event, false), true);
  on(pet, "lostpointercapture", (event) => endDrag(event, false));

  /* ── The things you can press ───────────────────────────────────────────
   *
   * One delegated handler, because the cards are pooled and rebuilt on every poll
   * and a listener per card would have to be taken off again.
   *
   * The order matters: a control is inside a card, so the control has to be asked
   * about first, or every stop button would also open the thread it belongs to.
   */

  /** Which entry a press landed on, whatever part of the card it hit. */
  const keyOf = (target) =>
    target instanceof Element ? (target.closest("[data-pet-key]")?.dataset.petKey ?? null) : null;

  const tell = (t, key) => {
    if (typeof key !== "string" || key.length === 0) return;
    if (desktop && t === "open") host.focusOwner?.();
    host.send({ t, key });
  };

  // The standard Codex badge can be dragged to a corner independently of the
  // mascot. Crossing its 4px threshold must suppress the following click.
  on(badge, "pointerdown", (event) => {
    if (event.button !== 0 || badge.disabled) return;
    event.stopPropagation();
    try { badge.setPointerCapture(event.pointerId); } catch {}
    badgeDrag = { pointerId: event.pointerId, x: event.clientX, y: event.clientY, moved: false };
  });
  on(badge, "pointermove", (event) => {
    if (badgeDrag === null || event.pointerId !== badgeDrag.pointerId) return;
    event.stopPropagation();
    const dx = event.clientX - badgeDrag.x;
    const dy = event.clientY - badgeDrag.y;
    if (!badgeDrag.moved && Math.abs(dx) < BADGE_DRAG_THRESHOLD && Math.abs(dy) < BADGE_DRAG_THRESHOLD) return;
    event.preventDefault();
    badgeDrag.moved = true;
    badge.style.translate = `${dx}px ${dy}px`;
  });
  const releaseBadge = (event, cancelled) => {
    const held = badgeDrag;
    if (held === null || event.pointerId !== held.pointerId) return;
    event.stopPropagation();
    badgeDrag = null;
    badge.style.removeProperty("translate");
    if (badge.hasPointerCapture?.(event.pointerId)) badge.releasePointerCapture(event.pointerId);
    if (cancelled || !held.moved) return;
    badgeCorner = `${event.clientY < y + height / 2 ? "top" : "bottom"}-${event.clientX < x + width / 2 ? "start" : "end"}`;
    pet.dataset.petBadgeCorner = badgeCorner;
    host.send({ t: "badge-corner", corner: badgeCorner });
    event.preventDefault();
    suppressBadgeClick = true;
    clearTimeout(badgeClickTimer);
    badgeClickTimer = setTimeout(() => { suppressBadgeClick = false; }, 0);
  };
  on(badge, "pointerup", (event) => releaseBadge(event, false));
  on(badge, "pointercancel", (event) => releaseBadge(event, true));
  on(badge, "lostpointercapture", () => {
    badgeDrag = null;
    badge.style.removeProperty("translate");
  });

  on(document, "click", (event) => {
    if (!(event.target instanceof Element)) return;

    /*
     * The badge, which is one control doing two jobs — Rr(), page 2949:
     *
     *   Rr = (e) => {
     *     if ((Lr(!1), e !== !0 && W && q.length > 1)) { …close-notification-stack…; Dr(); return }
     *     (Dr(), c(Ca, !1), w.set(wa, !1))
     *   }
     *
     * `Lr(!1)` gives up the quick-chat caret first. Then, with the stack open and
     * more than one thread in it, the press only closes the stack and stops there —
     * the pills are not put away until a second press has nothing left to collapse.
     * `Dr()` is `ft(!1), Wt(0)`: closed, and rewound to the top.
     */
    if (event.target.closest('[data-pet-hit="badge"]') !== null) {
      event.stopPropagation();
      if (suppressBadgeClick) { suppressBadgeClick = false; event.preventDefault(); return; }
      if (entries.length === 0 || badge.disabled) return;
      if (isPetEditor(document.activeElement)) document.activeElement.blur();
      if (stashed) {
        // Vr(): the count is the way back.
        stashed = false;
        stackExpanded = false;
        scrollOffset = 0;
        host.send({ t: "activity-visibility", visible: true });
      } else if (stackExpanded && entries.length > 1) {
        stackExpanded = false;
        scrollOffset = 0;
      } else {
        stashed = true;
        stackExpanded = false;
        scrollOffset = 0;
        host.send({ t: "activity-visibility", visible: false });
      }
      renderCluster();
      return;
    }

    const control = event.target.closest("[data-pet-control]");
    if (control !== null) {
      const key = keyOf(control);
      switch (control.dataset.petControl) {
        case "reply": {
          if (replyState?.key === key) {
            closeReply();
            break;
          }
          const card = cardFor(key);
          if (!card) break;
          closeReply();
          replyState = { key, draft: "", requestId: null, error: false };
          replyRevision++;
          setNearby(true);
          renderCluster();
          // Request native focus explicitly: an Electron overlay can select a
          // DOM field without emitting focus while its window is not focusable.
          focusEditor();
          card.replyInput.focus({ preventScroll: true });
          break;
        }
        case "stop":
          if (control.getAttribute("aria-hidden") !== "true") {
            if (replyState?.key === key) closeReply();
            tell("stop", key);
          }
          break;
        case "success":
        case "close":
          tell("dismiss", key);
          break;
        case "send":
          submitChat();
          break;
      }
      renderCluster();
      return;
    }

    const card = event.target.closest('[data-pet-hit="card"]');
    if (card === null) return;

    /*
     * onActivateNotification. A pile of more than one is a lid before it is a
     * button: the first press opens the stack and goes no further, because until
     * it is open there is no telling which of the threads underneath was meant.
     * One card on its own opens straight away.
     */
    if (!stackExpanded && entries.length > 1) {
      stackExpanded = true;
      scrollOffset = 0;
      renderCluster();
      return;
    }
    tell("open", keyOf(card));
  });

  /*
   * dbe(): the stack scrolls inside its 208 px viewport, clamped so it cannot be
   * pushed past either end. Only when it is open — a pile has nothing to scroll,
   * and swallowing the editor's own wheel events over a closed one would be rude.
   */
  on(
    tray,
    "wheel",
    (event) => {
      if (!stackExpanded) return;
      revealReply = false;
      const next = clampScroll(scrollOffset + event.deltaY);
      if (next === scrollOffset) return;
      event.preventDefault();
      scrollOffset = next;
      renderTray();
      layout();
    },
    { passive: false }
  );

  /** The chat pill, which is one line of text and the button on the end of it. */
  function submitChat() {
    const text = chatInput.value.trim();
    if (text.length === 0) return;
    chatInput.value = "";
    host.send({ t: "ask", text, key: null });
  }

  function closeReply() {
    if (replyState === null) return;
    const field = cardFor(replyState.key)?.replyInput;
    replyState = null;
    replyRevision++;
    if (document.activeElement === field) field.blur();
    composerClosed();
  }

  function submitReply(key) {
    const state = replyState;
    if (state === null || state.key !== key || state.requestId !== null) return;
    const text = state.draft.trim();
    if (!text) return;
    state.requestId = String(++replySequence);
    state.error = false;
    replyRevision++;
    renderCluster();
    try {
      host.send({ t: "ask", key, text, requestId: state.requestId });
    } catch {
      state.requestId = null;
      state.error = true;
      replyRevision++;
      renderCluster();
    }
  }

  function animateReplyLayout(reveal) {
    tray.dataset.petReplyLayout = "true";
    if (reveal) revealReply = true;
    clearTimeout(replyLayoutTimer);
    replyLayoutTimer = setTimeout(() => {
      replyLayoutTimer = undefined;
      if (disposed) return;
      heightKey = null;
      renderTray();
      layout();
      revealReply = false;
      if (replyState === null) delete tray.dataset.petReplyLayout;
    }, reducedMotion.matches ? 0 : 252);
  }

  // Codex's height curve is cubic-bezier(0.23, 1, 0.32, 1). Drive the height
  // and its measured stack positions in one frame, as its onUpdate callback
  // does; a CSS height transition can advance before ResizeObserver delivers.
  function replyEase(progress) {
    if (progress <= 0 || progress >= 1) return progress;
    let low = 0;
    let high = 1;
    for (let index = 0; index < 16; index++) {
      const t = (low + high) / 2;
      const x = 3 * (1 - t) ** 2 * t * 0.23 + 3 * (1 - t) * t ** 2 * 0.32 + t ** 3;
      if (x < progress) low = t;
      else high = t;
    }
    return 1 - (1 - (low + high) / 2) ** 3;
  }

  function animateReplies(now) {
    replyFrame = undefined;
    if (disposed) return;
    for (const card of cards) {
      const motion = card.replyMotion;
      if (!motion) continue;
      const progress = reducedMotion.matches ? 1 : Math.min(1, Math.max(0, (now - motion.started) / 220));
      const eased = replyEase(progress);
      card.replyBox.style.height = `${motion.height + (motion.targetHeight - motion.height) * eased}px`;
      card.replyBox.style.marginBottom = `${motion.margin + (motion.targetMargin - motion.margin) * eased}px`;
      if (progress === 1) card.replyMotion = null;
    }
    heightKey = null;
    renderTray();
    layout();
    if (cards.some(card => card.replyMotion)) replyFrame ??= requestAnimationFrame(animateReplies);
    else revealReply = false;
  }

  function sizeReply(card) {
    const open = replyState?.key === card.root.dataset.petKey;
    const next = open ? Math.max(26, card.replyForm.offsetHeight) : 0;
    if (card.replyTargetHeight === next) return;
    card.replyTargetHeight = next;
    const margin = open ? 14 : 0;
    animateReplyLayout(open);
    if (reducedMotion.matches) {
      card.replyMotion = null;
      card.replyBox.style.height = `${next}px`;
      card.replyBox.style.marginBottom = `${margin}px`;
    } else {
      card.replyMotion = {
        started: performance.now(),
        height: Number.parseFloat(card.replyBox.style.height) || 0,
        margin: Number.parseFloat(card.replyBox.style.marginBottom) || 0,
        targetHeight: next,
        targetMargin: margin
      };
      replyFrame ??= requestAnimationFrame(animateReplies);
    }
  }

  function syncReply(card, entry) {
    const state = replyState?.key === entry.key ? replyState : null;
    const open = state !== null;
    card.root.dataset.petReplying = String(open);
    card.reply.setAttribute("aria-label", `Trả lời ${entry.title}`);
    card.reply.setAttribute("aria-pressed", String(open));
    card.reply.tabIndex = card.root.dataset.petControlsVisible === "true" ? 0 : -1;
    card.replyBox.inert = !open;
    card.replyBox.setAttribute("aria-hidden", String(!open));
    card.replyForm.setAttribute("aria-busy", String(state?.requestId != null));
    card.replyInput.disabled = !open;
    card.replyInput.setAttribute("aria-label", `Follow up on ${entry.title}`);
    const draft = state?.draft ?? "";
    if (card.replyInput.value !== draft) card.replyInput.value = draft;
    card.replyError.hidden = !state?.error;
    sizeReply(card);
  }

  function scrollReplyIntoView() {
    if (!stackExpanded || replyState === null) return false;
    let top = 0;
    for (const entry of entries) {
      const size = heightOf(entry.key);
      if (entry.key === replyState.key) {
        const next = clampScroll(Math.min(top, Math.max(scrollOffset, top + size - STACK_VIEWPORT_HEIGHT)));
        if (next === scrollOffset) return false;
        scrollOffset = next;
        return true;
      }
      top += size + STACK_GAP;
    }
    return false;
  }

  const isPetEditor = (element) => element === chatInput ||
    (element instanceof HTMLTextAreaElement && tray.contains(element) && element.classList.contains("bettergravity-pet-card__reply-input"));

  function focusEditor() {
    if (desktop) host.setFocusable?.(true);
  }

  function editorBlur(event) {
    // Moving between the inline reply and quick chat must not give native focus
    // back to the application behind the floating window.
    if (desktop && !isPetEditor(event.relatedTarget)) host.setFocusable?.(false);
    composerClosed();
    if (pointerAt === null) forgetPointer();
    else updatePointer(pointerAt.x, pointerAt.y);
  }

  function wireReply(card) {
    const { replyForm: form, replyInput: field } = card;
    on(form, "pointerdown", (event) => {
      event.stopPropagation();
      focusEditor();
    });
    on(form, "click", (event) => event.stopPropagation());
    on(form, "keyup", (event) => event.stopPropagation());
    on(form, "submit", (event) => {
      event.preventDefault();
      event.stopPropagation();
      submitReply(keyOf(form));
    });
    on(field, "input", () => {
      if (replyState?.key !== keyOf(field)) return;
      replyState.draft = field.value;
      replyState.error = false;
      replyRevision++;
      renderTray();
      layout();
      composerChanged();
    });
    on(field, "focus", () => {
      focusEditor();
      if (setNearby(true)) renderCluster();
    });
    on(field, "blur", editorBlur);
    for (const type of ["select", "keyup", "pointerup", "scroll"]) on(field, type, composerChanged);
    on(field, "keydown", (event) => {
      event.stopPropagation();
      if (event.isComposing || event.keyCode === 229) return;
      if (event.key === "Enter" && !event.shiftKey) {
        event.preventDefault();
        form.requestSubmit();
      } else if (event.key === "Escape") {
        event.preventDefault();
        closeReply();
        renderCluster();
      }
    });
    on(field, "wheel", (event) => {
      // Let a multiline draft scroll before handing the wheel to the task list.
      const canScroll = event.deltaY < 0 ? field.scrollTop > 0 :
        field.scrollTop + field.clientHeight < field.scrollHeight;
      if (canScroll) event.stopPropagation();
    }, { passive: true });
  }

  /** hi(): the editor state that can move a caret, including multiline scroll. */
  const composerReading = (field) =>
    [
      field.value,
      field.selectionStart,
      field.selectionEnd,
      field.selectionDirection,
      field.scrollLeft,
      field.scrollTop
    ].join("\0");

  /** The `follow-up-editor-changed` half of frame 5666: measure, then report. */
  function composerChanged() {
    const field = document.activeElement;
    if (replyState === null || field !== cardFor(replyState.key)?.replyInput) {
      composerClosed();
      return;
    }
    const reading = composerReading(field);
    if (reading === caretReading) return;
    caretReading = reading;
    caretAt = caretPointOf(field);
    paint();
  }

  /** Losing the composer loses the point with it — `G(void 0)` clears `w`. */
  function composerClosed() {
    if (caretAt === null && caretReading === null) return;
    caretAt = null;
    caretReading = null;
    paint();
  }

  /*
   * onChange and onSelect, frame 5776. A value that changed and a caret that
   * moved are the same event as far as the head is concerned, so both arrive
   * here.
   *
   * Four listeners for React's two because `onSelect` is not the DOM event of
   * that name: Chromium fires `select` only when a range is actually selected,
   * and React's own plugin makes up the difference by watching keyup and mouseup
   * as well and firing when the selection reads differently. Which is why
   * composerChanged is gated on the reading rather than on the event — an arrow
   * key that moves the caret is a report, and a modifier that moves nothing is
   * not, whichever listener happens to catch it.
   */
  on(chatInput, "input", composerChanged);
  on(chatInput, "select", composerChanged);
  on(chatInput, "keyup", composerChanged);
  on(chatInput, "pointerup", composerChanged);
  // A non-focusable desktop window can focus a DOM input without receiving any
  // keys. Request native focus only while this editor is being used.
  on(chatInput, "pointerdown", focusEditor);
  on(chatInput, "focus", focusEditor);

  on(chatInput, "keydown", (event) => {
    // The editor has a great many global key handlers and no reason to see a
    // question being typed at the pet, so none of them get it.
    event.stopPropagation();
    if (event.isComposing || event.keyCode === 229) return;
    if (event.key === "Enter") {
      event.preventDefault();
      submitChat();
    }
    else if (event.key === "Escape") chatInput.blur();
  });

  // Losing the caret is what lets the cluster close again, and it may already be
  // outside the pet by then.
  on(chatInput, "blur", editorBlur);

  /* ── Talking to the other half ──────────────────────────────────────────
   *
   * `config` and `activity` are the sensor pushing new state;
   * `at` puts the pet back where it was last left, which is how a desktop pet
   * remembers its place across restarts; `reply-result` confirms a send or keeps
   * a failed draft in its card; `bye` is the teardown.
   */

  track(
    host.onMessage((message) => {
      if (message === null || typeof message !== "object") return;

      // While dragging across multiple screens, the window hops between monitors.
      if (message.type === "bettergravity:overlay-display-switched") {
        if (drag !== null && message.bounds && Number.isFinite(message.cursorX) && Number.isFinite(message.cursorY)) {
          const localX = message.cursorX - message.bounds.x;
          const localY = message.cursorY - message.bounds.y;
          drag.x = localX;
          drag.y = localY;
          place(localX - drag.grabX, localY - drag.grabY);
          refresh();
        }
        return;
      }

      // The native window also samples the desktop cursor. This recovers hover
      // and click-through state when Windows stops forwarding mousemove events.
      if (message.type === "bettergravity:overlay-pointer") {
        if (desktop && Number.isFinite(message.x) && Number.isFinite(message.y)) {
          if (drag !== null) {
            drag.samples = prune([...drag.samples, { x: message.x, y: message.y, timeMs: performance.now() }]);
            drag.hasMoved = true;
            drag.x = message.x;
            drag.y = message.y;
            place(message.x - drag.grabX, message.y - drag.grabY);
            refresh();
          } else {
            updatePointer(message.x, message.y);
          }
        }
        return;
      }
      if (message.type === "bettergravity:overlay-context-menu-result") {
        if (message.requestId !== menuRequest?.id) return;
        const request = menuRequest;
        menuRequest = null;
        if (message.unsupported) showPetMenu(request.point);
        else if (message.id === "skill-pet") triggerSpecialSkill(true);
        else if (message.id === "voice-test") speakPetEvent("greet", true);
        else if (message.id === "voice-toggle") {
          const nextReadAll = !(config.readAllMode !== false);
          config = { ...config, readAllMode: nextReadAll, voiceAlerts: true };
          if (!nextReadAll) {
            speechQueue.length = 0;
            isQueueSpeaking = false;
            try { window.speechSynthesis?.cancel?.(); } catch {}
          }
          renderMonitor();
          host.send({ t: "read-all-mode", enabled: nextReadAll });
          showBubble(
            nextReadAll
              ? "🗣️ Đã bật Nhân viên đọc hết mọi nội dung!"
              : "🔔 Đã tắt đọc chi tiết — chỉ báo khi xong / cần xác nhận",
            2400
          );
        }
        else if (message.id === "action-pet") triggerRandomAutoAction(true);
        else if (message.id === "close-pet") host.send({ t: "hide" });
        return;
      }

      switch (message.t) {
        case "reply-result": {
          if (replyState === null || typeof message.requestId !== "string" ||
              replyState.key !== message.key || replyState.requestId !== message.requestId) break;
          if (message.ok === true) closeReply();
          else {
            replyState.requestId = null;
            replyState.error = true;
            replyRevision++;
          }
          renderCluster();
          break;
        }
        case "config": {
          const before = config;
          config = { ...config, ...message.config };
          if (config.size !== before.size) applySize();
          if (config.sheet !== before.sheet || config.petId !== before.petId) {
            applySheet();
            syncGundamRigVisibility();
          }
          renderMonitor();
          renderActivity();
          paint();
          if (config.petId !== before.petId) {
            setTimeout(() => {
              if (!disposed && canRunAutonomousAction(true)) {
                speakPetEvent("greet", false);
                triggerSpecialSkill(true);
              }
            }, 600);
          }
          break;
        }
        case "live-read": {
          if (Array.isArray(message.chunks) && message.chunks.length > 0) {
            enqueueEmployeeSpeech(message.chunks);
          }
          break;
        }
        case "telemetry": {
          monitorTelemetry = message.telemetry ?? null;
          renderMonitor();
          layout();
          syncDeskOverlay();
          const steps = Array.isArray(monitorTelemetry?.liveSteps)
            ? monitorTelemetry.liveSteps
            : Array.isArray(monitorTelemetry?.activeConversation?.steps)
              ? monitorTelemetry.activeConversation.steps
              : [];
          const latestStep = steps.length > 0 ? steps[steps.length - 1] : null;
          if (latestStep && (monitorTelemetry?.isWorking || working || latestStep.status === "running" || latestStep.status === "waiting")) {
            narrateAntigravityStep(latestStep);
          }
          break;
        }
        case "activity": {
          const wasWorking = working;
          const prevWaitingKeys = new Set(entries.filter((e) => e.status === "waiting").map((e) => e.key));
          const prevFailedKeys = new Set(entries.filter((e) => e.status === "failed").map((e) => e.key));
          entries = Array.isArray(message.entries) ? message.entries : [];
          working = message.working === true || entries.some((entry) => entry.status === "running");
          const hasNewWaiting = entries.some((e) => e.status === "waiting" && !prevWaitingKeys.has(e.key));
          const hasNewFailed = entries.some((e) => e.status === "failed" && !prevFailedKeys.has(e.key));
          renderMonitor();
          renderActivity();
          syncDeskOverlay();
          if (hasNewWaiting) {
            speakPetEvent("waiting", false);
          } else if (hasNewFailed) {
            speakPetEvent("failed", false);
          } else if (wasWorking && !working) {
            speakPetEvent("done", false);
            onWorkCompletedCelebration();
          }
          break;
        }
        case "at": {
          if (Number.isFinite(message.x) && Number.isFinite(message.y)) {
            stopMomentum();
            place(message.x, message.y);
          }
          break;
        }
        case "bye": {
          dispose();
          break;
        }
      }
    })
  );

  /* ── Autonomous Living Behavior Engine (6+ actions/pet + Gundam Flight & Fullscreen Ultimate) ── */
  const PET_PROFILES = {
    "gundam-rx-zero": {
      isMecha: true,
      sitProps: ["⚡ Nạp lõi GN", "🛡️ Khiên Plasma", "🔧 Bảo trì Mecha"],
      greetings: ["RX-Zero sẵn sàng xuất kích!", "Hệ thống Zero đã kích hoạt!", "Phi công, chờ lệnh!"],
      cheerText: "Nhiệm vụ hoàn tất · Overdrive!"
    },
    "chibi-aoi": { sitProps: ["💻 Đang gõ code...", "☕ Nhâm nhi cà phê", "📐 Xem kiến trúc"], greetings: ["Chào bạn, code mượt nhé!", "Aoi ở đây hỗ trợ bạn!"], cheerText: "Build xanh rồi! ✨" },
    "chibi-hana": { sitProps: ["🌸 Vẽ hoa anh đào", "🎨 Phác thảo UI", "🍵 Uống trà matcha"], greetings: ["Hôm nay thật tươi mới! 🌸", "Hana chào bạn nè!"], cheerText: "Tuyệt vời quá! 💖" },
    "chibi-kaito": { sitProps: ["🎧 Nghe nhạc lo-fi", "🎵 Gõ nhịp chill", "⚡ Nghỉ giữa hiệp"], greetings: ["Yo! Sẵn sàng tăng tốc chưa?", "Kaito đây! ⚡"], cheerText: "Đỉnh cao luôn! 🔥" },
    "chibi-momo": { sitProps: ["🍰 Ăn bánh ngọt", "🍓 Nhấm nháp trà sữa", "🎀 Ngồi chơi chill"], greetings: ["Momo cổ vũ bạn nè! 🎀", "Cố lên nha~"], cheerText: "Hoan hô! 🎉" },
    "chibi-leo": { sitProps: ["📖 Đọc tài liệu", "🧩 Giải đố logic", "☕ Thư giãn"], greetings: ["Leo đang canh tiến độ!", "Mọi thứ trong tầm kiểm soát!"], cheerText: "Hoàn thành xuất sắc! 🏆" },
    "chibi-sora": { sitProps: ["✨ Ngắm sao trời", "☁️ Mơ mộng", "🎵 Hát khe khẽ"], greetings: ["Sora chúc bạn ngày vui! ✨", "Cùng bay cao nào!"], cheerText: "Lấp lánh quá! ⭐" },
    "chibi-haru": { sitProps: ["🌿 Tưới cây nhỏ", "☀️ Tắm nắng", "🍀 Ngồi chill"], greetings: ["Haru mang năng lượng mới!", "Chào buổi làm việc vui vẻ!"], cheerText: "Siêu mượt! 🌿" },
    "chibi-luna": { sitProps: ["🌙 Quan sát đêm sao", "🔮 Đọc thiên văn", "✨ Nghỉ ngơi"], greetings: ["Luna luôn đồng hành cùng bạn 🌙", "Bình tĩnh & sắc bén nhé!"], cheerText: "Chuẩn xác tuyệt đối! 🌙" },
    "chibi-ren": { sitProps: ["🎮 Chơi mini game", "🕹️ Luyện phản xạ", "🥤 Uống soda"], greetings: ["Ren vào trận đây! 🎮", "Combo nào bạn ơi!"], cheerText: "GG WP! 🏆" },
    "chibi-yuki": { sitProps: ["❄️ Tạo bông tuyết", "⛄ Ngồi thư giãn", "☕ Ca cao nóng"], greetings: ["Yuki giữ máy mát rượi! ❄️", "Chào bạn nha~"], cheerText: "Đẹp như tuyết đầu mùa! ❄️" },
    "rocky": { sitProps: ["🔮 Chơi khối năng lượng", "🎲 Lăn xúc xắc", "⭐ Ngồi thư giãn"], greetings: ["Rocky sẵn sàng đồng hành!", "Chào bạn! 👋"], cheerText: "Xuất sắc! 🎉" }
  };

  const isGundamPet = () => String(config.petId || "").toLowerCase().includes("gundam");
  const currentPetProfile = () => {
    const id = String(config.petId || "rocky").toLowerCase();
    if (id.includes("gundam")) return PET_PROFILES["gundam-rx-zero"];
    return PET_PROFILES[id] || PET_PROFILES.rocky;
  };

  /* ── 12-Pet Clear Natural Voice Announcement Engine (Neural Priority + Anti-Repetition) ── */
  const PET_VOICE_PROFILES = {
    "gundam-rx-zero": {
      gender: "male", pitch: 0.91, rate: 0.99, chime: [523, 659, 784, 1046], wave: "triangle",
      waiting: ["Có bước mới đang chờ bạn xác nhận nhé.", "Hệ thống tạm dừng, mời bạn duyệt lệnh tiếp theo."],
      done: ["Nhiệm vụ đã hoàn tất, mời bạn kiểm tra kết quả.", "Đã xử lý xong toàn bộ yêu cầu rồi nhé."],
      failed: ["Tác vụ vừa gặp sự cố, bạn kiểm tra lại giúp nhé."],
      greet: ["Gundam RX-Zero đã sẵn sàng đồng hành cùng bạn."]
    },
    "chibi-kaito": {
      gender: "male", pitch: 0.98, rate: 1.02, chime: [440, 554, 659], wave: "triangle",
      waiting: ["Có câu hỏi cần bạn xác nhận để chạy tiếp nè.", "Bạn duyệt nhanh bước này giúp mình nhé."],
      done: ["Xong hết rồi bạn ơi, tác vụ đã hoàn tất gọn gàng."],
      failed: ["Vừa có chút trục trặc ở bước này, bạn xem lại nhé."],
      greet: ["Chào bạn, Kaito sẵn sàng báo tiến độ cho bạn đây."]
    },
    "chibi-leo": {
      gender: "male", pitch: 0.93, rate: 0.97, chime: [392, 494, 587], wave: "sine",
      waiting: ["Có một yêu cầu xác nhận mới, mời bạn xem qua nhé.", "Tiến trình đang tạm dừng chờ quyết định của bạn."],
      done: ["Báo cáo hoàn tất, mọi công việc đã được xử lý gọn gàng."],
      failed: ["Phát hiện lỗi trong tiến trình vừa chạy, bạn kiểm tra nhé."],
      greet: ["Chào bạn, mình là Leo, sẽ theo sát tiến độ giúp bạn."]
    },
    "chibi-haru": {
      gender: "male", pitch: 1.0, rate: 1.0, chime: [523, 587, 659], wave: "sine",
      waiting: ["Có một bước nhỏ cần bạn xác nhận nè.", "Nhấn xác nhận để tiếp tục nha bạn."],
      done: ["Xong xuôi cả rồi, nhiệm vụ đã hoàn thành."],
      failed: ["Tiến trình vừa báo lỗi nhẹ, bạn vào xem giúp nhé."],
      greet: ["Chào buổi làm việc vui vẻ, mình là Haru."]
    },
    "chibi-ren": {
      gender: "male", pitch: 0.96, rate: 1.03, chime: [494, 659, 880], wave: "triangle",
      waiting: ["Đang chờ bạn chốt phương án cho bước này nhé.", "Đến lượt bạn bấm xác nhận rồi đó."],
      done: ["Hoàn thành gọn gàng rồi, mời bạn kiểm tra kết quả."],
      failed: ["Vừa vướng lỗi nhỏ rồi, vào kiểm tra ngay nhé."],
      greet: ["Chào đồng đội, Ren đã sẵn sàng hỗ trợ bạn."]
    },
    "rocky": {
      gender: "male", pitch: 0.98, rate: 1.0, chime: [466, 587, 698], wave: "triangle",
      waiting: ["Có bước cần bạn xác nhận để làm tiếp đó.", "Có thông báo mới cần bạn duyệt ngay nè."],
      done: ["Hoàn thành rồi, mọi thứ đã được xử lý xong."],
      failed: ["Có lỗi vừa xảy ra, bạn kiểm tra lại giúp nhé."],
      greet: ["Xin chào, mình là Rocky, trợ lý nhắc việc của bạn."]
    },
    "chibi-aoi": {
      gender: "female", pitch: 1.04, rate: 1.0, chime: [587, 740, 880], wave: "sine",
      waiting: ["Có câu hỏi cần bạn xác nhận để tiếp tục nhé.", "Có bước quan trọng đang chờ bạn duyệt nè."],
      done: ["Xong rồi nè, tác vụ đã hoàn thành, bạn vào kiểm tra nhé."],
      failed: ["Có lỗi nhỏ xuất hiện rồi, bạn xem lại cùng Aoi nhé."],
      greet: ["Chào bạn, mình là Aoi, sẽ nhắc bạn mỗi khi cần xác nhận."]
    },
    "chibi-hana": {
      gender: "female", pitch: 1.08, rate: 0.98, chime: [659, 784, 988], wave: "sine",
      waiting: ["Nhắc nhẹ bạn nhé, có một bước đang chờ bạn xác nhận.", "Có câu hỏi nhỏ đang đợi bạn trả lời nè."],
      done: ["Mọi thứ đã làm xong hết rồi, mời bạn xem qua nhé."],
      failed: ["Có một chút lỗi nhỏ xảy ra rồi, bạn xem lại giúp nhé."],
      greet: ["Chào bạn, mình là Hana, chúc bạn làm việc thật hiệu quả."]
    },
    "chibi-momo": {
      gender: "female", pitch: 1.1, rate: 1.02, chime: [784, 988, 1175], wave: "sine",
      waiting: ["Có bước đang chờ bạn xác nhận nè.", "Bấm xác nhận giúp mình chạy tiếp nhé."],
      done: ["Hoan hô, xong hết cả rồi nè."],
      failed: ["Có chút lỗi nhỏ rồi, bạn vào xem giúp nha."],
      greet: ["Chào bạn, Momo đây, mình sẽ báo tin mỗi khi làm xong nhé."]
    },
    "chibi-sora": {
      gender: "female", pitch: 1.06, rate: 0.99, chime: [698, 880, 1046], wave: "sine",
      waiting: ["Đang đợi bạn xác nhận câu hỏi để chạy tiếp đó.", "Bạn vào duyệt bước mới giúp mình nhé."],
      done: ["Đã hoàn thành xong toàn bộ công việc rồi nè."],
      failed: ["Tác vụ vừa gặp lỗi nhỏ, bạn kiểm tra giúp nhé."],
      greet: ["Xin chào, mình là Sora, luôn sẵn sàng báo tiến độ cho bạn."]
    },
    "chibi-luna": {
      gender: "female", pitch: 1.0, rate: 0.96, chime: [440, 523, 659], wave: "sine",
      waiting: ["Đang chờ quyết định xác nhận từ bạn.", "Có một câu hỏi cần bạn phê duyệt trước khi bước tiếp."],
      done: ["Mọi thứ đã hoàn thành chuẩn xác, mời bạn kiểm tra kết quả."],
      failed: ["Phát hiện trục trặc nhỏ trong bước vừa rồi, bạn xem qua nhé."],
      greet: ["Chào bạn, mình là Luna, sẽ thông báo rõ ràng mọi tiến độ."]
    },
    "chibi-yuki": {
      gender: "female", pitch: 1.06, rate: 0.97, chime: [740, 880, 1109], wave: "sine",
      waiting: ["Nhắc bạn nhé, có bước đang chờ bạn xác nhận.", "Có một thao tác cần bạn đồng ý để tiếp tục."],
      done: ["Đã xử lý xong xuôi hết rồi bạn nhé."],
      failed: ["Có lỗi nhỏ xuất hiện, bạn vào xem cùng Yuki nhé."],
      greet: ["Chào bạn, mình là Yuki, rất vui được đồng hành cùng bạn."]
    }
  };

  const currentVoiceProfile = () => {
    const id = String(config.petId || "rocky").toLowerCase();
    if (id.includes("gundam")) return PET_VOICE_PROFILES["gundam-rx-zero"];
    return PET_VOICE_PROFILES[id] || PET_VOICE_PROFILES.rocky;
  };

  let voiceAudioCtx = null;
  let lastVoiceAtByEvent = Object.create(null);
  let cachedVoicesList = [];

  function refreshCachedVoices() {
    try {
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        const list = window.speechSynthesis.getVoices() || [];
        if (list.length > 0) cachedVoicesList = list;
      }
    } catch {
      // ignore
    }
    return cachedVoicesList;
  }

  try {
    refreshCachedVoices();
    window.speechSynthesis?.addEventListener?.("voiceschanged", refreshCachedVoices);
  } catch {
    // ignore
  }

  function playPetChime(profile) {
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      if (!voiceAudioCtx) voiceAudioCtx = new AC();
      if (voiceAudioCtx.state === "suspended") void voiceAudioCtx.resume();
      const now = voiceAudioCtx.currentTime;
      const notes = Array.isArray(profile.chime) ? profile.chime : [523, 659];
      notes.forEach((freq, idx) => {
        const osc = voiceAudioCtx.createOscillator();
        const gain = voiceAudioCtx.createGain();
        osc.type = profile.wave || "sine";
        osc.frequency.setValueAtTime(freq, now + idx * 0.065);
        gain.gain.setValueAtTime(0.0001, now + idx * 0.065);
        gain.gain.exponentialRampToValueAtTime(0.055, now + idx * 0.065 + 0.015);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.065 + 0.16);
        osc.connect(gain);
        gain.connect(voiceAudioCtx.destination);
        osc.start(now + idx * 0.065);
        osc.stop(now + idx * 0.065 + 0.18);
      });
    } catch {
      // AudioContext unavailable or blocked before user gesture.
    }
  }

  function getActivePetsLocale() {
    try {
      const fromWindow = typeof window !== "undefined" && typeof window.__AMD_LANGPACK_LOCALE__ === "string"
        ? window.__AMD_LANGPACK_LOCALE__.trim()
        : "";
      if (fromWindow) return fromWindow;
    } catch {}
    return "vi";
  }

  function resolveTtsLangTag(locale) {
    const map = {
      vi: "vi-VN", en: "en-US", "zh-CN": "zh-CN", "zh-SG": "zh-CN", "zh-TW": "zh-TW",
      ja: "ja-JP", ko: "ko-KR", ru: "ru-RU", hi: "hi-IN", id: "id-ID",
      th: "th-TH", es: "es-ES", fr: "fr-FR", de: "de-DE", pt: "pt-BR", it: "it-IT"
    };
    return map[locale] || "vi-VN";
  }

  function stripSpeechDurations(raw) {
    let text = String(raw || "");
    if (!text) return "";
    // Remove compact & compound timer durations such as "2m 32s", "1h 05m 12s", "18s", "<1m", "450ms", "02:32", "01:02:32"
    text = text
      .replace(/[(\[]\s*(?:(?:<\s*)?\d+\s*(?:d|days?|h|hrs?|hours?|m|mins?|minutes?|s|secs?|seconds?|ms)\b[\s,]*)+[)\]]/gi, " ")
      .replace(/(?:^|[\s·•\-–—|])(?:<\s*)?\d+\s*(?:d|days?|h|hrs?|hours?|m|mins?|minutes?|s|secs?|seconds?|ms)\b(?:\s*,?\s*\d+\s*(?:h|hrs?|hours?|m|mins?|minutes?|s|secs?|seconds?|ms)\b)*/gi, " ")
      .replace(/(?:^|[\s·•\-–—|])\d{1,2}:\d{2}(?::\d{2})?\b/g, " ")
      .replace(/(?:^|[\s·•\-–—|])(?:trong\s+|đã\s+chạy\s+)?\d+\s*(?:giờ|phút|giây)(?:\s+\d+\s*(?:giờ|phút|giây))*/gi, " ")
      .replace(/(?:^|[\s·•\-–—|])\d+\s*(?:小时|分钟|秒|時間|分|시간|분|초)\b/g, " ")
      .replace(/\s*[·•|]\s*(?=[.,!?]|$)/g, "")
      .replace(/\(\s*\)|\[\s*\]/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    return text;
  }

  function pickVoiceForPet(gender) {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) {
      return { voice: null, genderMatched: false, isNatural: false };
    }
    const voices = refreshCachedVoices();
    if (!voices.length) return { voice: null, genderMatched: false, isNatural: false };

    const activeLoc = getActivePetsLocale();
    const langPrefix = resolveTtsLangTag(activeLoc).split("-")[0].toLowerCase();
    const isTargetLang = (v) => String(v.lang || "").toLowerCase().startsWith(langPrefix) || (langPrefix === "vi" && /vietnam/i.test(v.name || ""));
    const isNatural = (v) => /\b(natural|neural|online|google|wavenet|studio)\b/i.test(v.name || "");
    const isMaleVoice = (v) => /\b(namminh|nam\b|minh|male|david|guy|mark|george|ryan|christopher)\b/i.test(v.name || "");
    const isFemaleVoice = (v) => /\b(hoaimy|my\b|linh|female|zira|aria|jenny|hazel|sara|emma|clara|\ban\b)\b/i.test(v.name || "");

    const scoreVoice = (v) => {
      let score = 0;
      if (isTargetLang(v)) score += 100;
      if (isNatural(v)) score += 60;
      const matchesGender = gender === "male" ? isMaleVoice(v) : isFemaleVoice(v);
      const oppositeGender = gender === "male" ? isFemaleVoice(v) : isMaleVoice(v);
      if (matchesGender) score += 25;
      else if (!oppositeGender) score += 8;
      if (langPrefix === "vi" && /hoaimy|namminh/i.test(v.name || "")) score += 15;
      if (v.default) score += 2;
      return score;
    };

    const sorted = [...voices].sort((a, b) => scoreVoice(b) - scoreVoice(a));
    const best = sorted[0] || null;
    if (!best) return { voice: null, genderMatched: false, isNatural: false };
    const genderMatched = gender === "male" ? isMaleVoice(best) : isFemaleVoice(best);
    return { voice: best, genderMatched, isNatural: isNatural(best) };
  }

  function formatPathForSpeech(rawDetail) {
    const cleaned = stripSpeechDurations(String(rawDetail || "").replace(/["'`]/g, "")).trim();
    if (!cleaned) return "";
    // If it looks like a file path, speak only the concise file name without extension noise
    if (/[\\/]/.test(cleaned) && !/\s{2,}/.test(cleaned)) {
      const parts = cleaned.split(/[\\/]/).filter(Boolean);
      const base = parts[parts.length - 1] || cleaned;
      return base.replace(/\.(tsx|ts|jsx|js|css|scss|json|rs|md|cjs|mjs|py|html)$/i, "");
    }
    return cleaned;
  }

  function sanitizeSpeechText(raw) {
    let text = stripSpeechDurations(raw)
      .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, " ")
      .replace(/[`*_~#<>{}[\]|\\]/g, " ")
      .replace(/::|->|=>/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    // Skip speaking if only bare numbers/punctuation remain after removing timer durations
    if (!/[A-Za-z\u00c0-\u024f\u0400-\u04ff\u0900-\u097f\u0e00-\u0e7f\u1e00-\u1eff\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]{2}/.test(text)) {
      return "";
    }
    const activeLoc = getActivePetsLocale();
    if (activeLoc === "vi") {
      // Make technical names easier for Vietnamese TTS engines to pronounce clearly
      text = text
        .replace(/\bAntigravity\b/gi, "hệ thống")
        .replace(/\bTypeScript\b/gi, "Tai-xờ-críp");
    }
    text = text.replace(/\s+([.,!?])/g, "$1").trim();
    if (text.length > 135) {
      text = `${text.slice(0, 132).replace(/\s+\S*$/, "")}.`;
    }
    return text;
  }

  function computeClearSpeechParams(profile, picked) {
    let pitch = typeof profile.pitch === "number" ? profile.pitch : 1.0;
    // Keep pitch inside a crisp, natural human band — never distort down to 0.58 or shriek at 1.42
    if (profile.gender === "male") {
      if (!picked.genderMatched) {
        pitch = Math.max(0.88, Math.min(0.94, pitch - 0.04));
      } else {
        pitch = Math.max(0.90, Math.min(1.02, pitch));
      }
    } else {
      if (!picked.genderMatched) {
        pitch = Math.max(1.04, Math.min(1.13, pitch + 0.04));
      } else {
        pitch = Math.max(0.98, Math.min(1.12, pitch));
      }
    }
    const baseRate = typeof profile.rate === "number" ? profile.rate : 1.0;
    const rate = Math.max(0.94, Math.min(1.04, picked.isNatural ? baseRate : baseRate * 0.98));
    return { pitch, rate };
  }

  const speechQueue = [];
  let isQueueSpeaking = false;

  function pumpSpeechQueue() {
    if (disposed || isQueueSpeaking || speechQueue.length === 0) return;
    if (config.voiceAlerts === false || config.readAllMode === false) {
      speechQueue.length = 0;
      return;
    }
    const nextText = speechQueue.shift();
    if (!nextText) return;
    const profile = currentVoiceProfile();
    showBubble(nextText, Math.min(5800, Math.max(2600, nextText.length * 50)));
    try {
      if (typeof window === "undefined" || !("speechSynthesis" in window) || typeof SpeechSynthesisUtterance === "undefined") {
        return;
      }
      const spoken = sanitizeSpeechText(nextText);
      if (!spoken) return;
      const synth = window.speechSynthesis;
      const utter = new SpeechSynthesisUtterance(spoken);
      utter.lang = resolveTtsLangTag(getActivePetsLocale());
      const picked = pickVoiceForPet(profile.gender);
      if (picked.voice) utter.voice = picked.voice;
      const { pitch, rate } = computeClearSpeechParams(profile, picked);
      utter.pitch = pitch;
      utter.rate = rate;
      utter.volume = 0.95;
      isQueueSpeaking = true;
      const finish = () => {
        isQueueSpeaking = false;
        if (!disposed && speechQueue.length > 0) {
          setTimeout(pumpSpeechQueue, 160);
        }
      };
      utter.onend = finish;
      utter.onerror = finish;
      synth.speak(utter);
    } catch {
      isQueueSpeaking = false;
    }
  }

  function enqueueEmployeeSpeech(chunks) {
    if (disposed || config.voiceAlerts === false || config.readAllMode === false) return;
    for (const raw of chunks) {
      const text = String(raw || "").replace(/\s+/g, " ").trim();
      if (text.length < 3) continue;
      if (speechQueue[speechQueue.length - 1] === text) continue;
      speechQueue.push(text);
    }
    while (speechQueue.length > 6) speechQueue.shift();
    pumpSpeechQueue();
  }

  function speakRawLine(text, profile, { playChime = false, interrupt = true, bubbleMs = 4200 } = {}) {
    if (disposed || !text) return;
    showBubble(text, bubbleMs);
    if (playChime) playPetChime(profile);
    try {
      if (typeof window === "undefined" || !("speechSynthesis" in window) || typeof SpeechSynthesisUtterance === "undefined") {
        return;
      }
      const spoken = sanitizeSpeechText(text);
      if (!spoken) return;
      const synth = window.speechSynthesis;
      if (interrupt) {
        speechQueue.length = 0;
        isQueueSpeaking = false;
        synth.cancel();
      } else if (synth.speaking || isQueueSpeaking) {
        enqueueEmployeeSpeech([text]);
        return;
      }
      const utter = new SpeechSynthesisUtterance(spoken);
      utter.lang = resolveTtsLangTag(getActivePetsLocale());
      const picked = pickVoiceForPet(profile.gender);
      if (picked.voice) utter.voice = picked.voice;
      const { pitch, rate } = computeClearSpeechParams(profile, picked);
      utter.pitch = pitch;
      utter.rate = rate;
      utter.volume = 0.95;
      isQueueSpeaking = true;
      const done = () => {
        isQueueSpeaking = false;
        if (!disposed && speechQueue.length > 0) setTimeout(pumpSpeechQueue, 160);
      };
      utter.onend = done;
      utter.onerror = done;
      synth.speak(utter);
    } catch {
      isQueueSpeaking = false;
    }
  }

  let lastSpokenStepKey = "";
  let lastStepVoiceAt = 0;
  let lastStepKind = "";
  let stepPhraseCursor = 0;
  const recentSpokenMap = new Map();
  const RECENT_DEDUPE_MS = 25000;

  function pickVariedPhrase(options) {
    if (!options || options.length === 0) return "";
    const idx = stepPhraseCursor % options.length;
    stepPhraseCursor += 1;
    return options[idx];
  }

  function hasActionPrefix(text) {
    return /^(?:Đang |Đã |Thực thi|Kiểm tra|Mở |Quét |Chỉnh sửa|Áp dụng|Reading|Read |Running|Ran |Editing|Edited|Writing|Wrote|Searching|Searched|Executing|Executed|Analyzing|Exploring|Inspecting|Planning|Checking|Updating|Building|Testing|Loading|Waiting|Working|Thinking|正在|已|実行|読み取り|실행|읽|Выполн|Чтение)/i.test(text);
  }

  function buildDetailedStepSentence(step) {
    const rawLabel = stripSpeechDurations(String(step?.label || "").replace(/\s+/g, " ")).trim();
    const rawDetail = stripSpeechDurations(String(step?.detail || "").replace(/\s+/g, " ")).trim();
    const kind = String(step?.kind || "tool").toLowerCase();
    const cleanTarget = formatPathForSpeech(rawDetail);
    const shortDetail = cleanTarget.length > 42 ? cleanTarget.slice(0, 42).trim() : cleanTarget;
    const activeLoc = getActivePetsLocale();

    // Non-Vietnamese locale support for Pets step narration
    if (activeLoc !== "vi") {
      if (step?.status === "waiting") {
        return rawLabel ? `${rawLabel}` : (activeLoc === "en" ? "Waiting for your confirmation." : "Waiting for confirmation.");
      }
      if (step?.status === "error") {
        return rawLabel ? `${rawLabel}` : (activeLoc === "en" ? "A step encountered an error." : "Error.");
      }
      if (rawLabel && hasActionPrefix(rawLabel)) return `${rawLabel}.`;
      if (activeLoc === "en") {
        switch (kind) {
          case "read": return shortDetail ? `Reading ${shortDetail}.` : "Reading project files.";
          case "edit": return shortDetail ? `Editing ${shortDetail}.` : "Editing source code.";
          case "cmd": return shortDetail ? `Running ${shortDetail}.` : "Running command.";
          case "search": return shortDetail ? `Searching ${shortDetail}.` : "Searching workspace.";
          case "plan": return shortDetail ? `Planning ${shortDetail}.` : "Planning next steps.";
          case "browser": return shortDetail ? `Checking browser ${shortDetail}.` : "Checking browser.";
          case "think": return rawLabel && rawLabel.length > 6 ? rawLabel : "Analyzing next step.";
          default: return shortDetail ? `Working on ${shortDetail}.` : (rawLabel ? `Working on ${rawLabel}.` : "");
        }
      }
      if (rawLabel) return `${rawLabel}.`;
      return shortDetail ? `${shortDetail}.` : "";
    }

    if (step?.status === "waiting") {
      return rawLabel
        ? `Đang chờ bạn xác nhận bước ${rawLabel}.`
        : "Có bước mới đang chờ bạn xác nhận nhé.";
    }
    if (step?.status === "error") {
      return rawLabel
        ? `Bước ${rawLabel} vừa gặp sự cố, bạn xem lại nhé.`
        : "Tác vụ vừa gặp sự cố, bạn kiểm tra lại giúp nhé.";
    }

    switch (kind) {
      case "read":
        return shortDetail
          ? pickVariedPhrase([
              `Đang đọc tệp ${shortDetail}.`,
              `Kiểm tra nội dung ${shortDetail}.`,
              `Mở xem nhanh ${shortDetail}.`,
            ])
          : pickVariedPhrase([
              "Đang đọc và kiểm tra mã nguồn.",
              "Đang xem qua tệp dự án.",
            ]);
      case "edit":
        return shortDetail
          ? pickVariedPhrase([
              `Đang cập nhật tệp ${shortDetail}.`,
              `Chỉnh sửa mã trong ${shortDetail}.`,
              `Áp dụng thay đổi cho ${shortDetail}.`,
            ])
          : pickVariedPhrase([
              "Đang chỉnh sửa mã nguồn.",
              "Đang ghi các thay đổi mới.",
            ]);
      case "cmd":
        return shortDetail
          ? pickVariedPhrase([
              `Đang chạy lệnh ${shortDetail}.`,
              `Thực thi kiểm tra ${shortDetail}.`,
            ])
          : pickVariedPhrase([
              "Đang chạy lệnh kiểm tra hệ thống.",
              "Đang biên dịch và xác minh kết quả.",
            ]);
      case "search":
        return shortDetail
          ? pickVariedPhrase([
              `Đang tìm kiếm ${shortDetail} trong dự án.`,
              `Quét mã nguồn tìm ${shortDetail}.`,
            ])
          : "Đang quét tìm thông tin trong dự án.";
      case "plan":
        return shortDetail
          ? `Đang lập kế hoạch: ${shortDetail}.`
          : "Đang lập kế hoạch cho các bước tiếp theo.";
      case "browser":
        return shortDetail
          ? `Đang mở trình duyệt kiểm tra ${shortDetail}.`
          : "Đang mở trình duyệt kiểm tra trực tiếp.";
      case "think":
        return rawLabel && rawLabel.length > 6 && !/^(antigravity )?đang xử lý/i.test(rawLabel)
          ? (hasActionPrefix(rawLabel) ? `${rawLabel}.` : `Đang phân tích: ${rawLabel}.`)
          : "Đang phân tích bước tiếp theo.";
      default:
        if (shortDetail) return `Đang xử lý ${shortDetail}.`;
        if (rawLabel && !/^(antigravity )?đang xử lý/i.test(rawLabel)) {
          return hasActionPrefix(rawLabel) ? `${rawLabel}.` : `Đang thực hiện: ${rawLabel}.`;
        }
        return "";
    }
  }

  function narrateAntigravityStep(step) {
    if (disposed || config.voiceAlerts === false || !step) return;
    const isUrgent = step.status === "waiting" || step.status === "error";
    if (!isUrgent && config.readAllMode === false) return;
    const kind = String(step.kind || "tool").toLowerCase();
    const normLabel = stripSpeechDurations(step.label || "").trim().toLowerCase();
    const normDetail = formatPathForSpeech(step.detail || "").toLowerCase();
    const key = `${kind}|${step.status || ""}|${normLabel}|${normDetail}`;
    if (!key.replace(/\|/g, "") || key === lastSpokenStepKey) return;

    const now = Date.now();
    // Prune stale dedupe entries and block repeating the same step within 25s
    for (const [k, ts] of recentSpokenMap.entries()) {
      if (now - ts > RECENT_DEDUPE_MS) recentSpokenMap.delete(k);
    }
    if (!isUrgent) {
      const prevSameAt = recentSpokenMap.get(key);
      if (prevSameAt && now - prevSameAt < RECENT_DEDUPE_MS) return;
      const minGap = kind === lastStepKind ? 5200 : 4200;
      if (now - lastStepVoiceAt < minGap) return;
    }

    const sentence = buildDetailedStepSentence(step);
    if (!sentence) return;

    lastSpokenStepKey = key;
    lastStepVoiceAt = now;
    lastStepKind = kind;
    recentSpokenMap.set(key, now);
    const profile = currentVoiceProfile();
    speakRawLine(sentence, profile, {
      playChime: isUrgent,
      interrupt: isUrgent,
      bubbleMs: 4000
    });
  }

  function speakPetEvent(eventKind, force = false) {
    if (disposed) return;
    if (!force && config.voiceAlerts === false) return;
    const now = Date.now();
    const cooldownMs = eventKind === "waiting" ? 5500 : eventKind === "done" ? 6000 : 5000;
    if (!force && now - (lastVoiceAtByEvent[eventKind] || 0) < cooldownMs) return;
    lastVoiceAtByEvent[eventKind] = now;
    if (eventKind === "done" || eventKind === "failed") {
      lastSpokenStepKey = "";
      lastStepKind = "";
    }

    const profile = currentVoiceProfile();
    const lines = profile[eventKind] || profile.greet;
    const text = lines[Math.floor(Math.random() * lines.length)];
    speakRawLine(text, profile, { playChime: true, interrupt: true, bubbleMs: 4200 });
  }

  // Pre-warm OS voice list
  try { window.speechSynthesis?.getVoices?.(); } catch {}

  /* ── 60fps HD Pixel-Art Gundam RX-Zero Renderer (Uses Authentic Spritesheet + Real Leg Stride!) ── */
  let rigRaf;
  // Sprite animation reads well at 30fps; painting every display frame doubles CPU/GPU cost.
  const PET_CANVAS_FRAME_MS = 1000 / 30;
  let lastRigPaintAt = 0;
  let gundamSheetImg = null;
  let gundamSheetSrc = "";
  const rigState = {
    mode: "idle", // idle | walk | run | fly | dash | slash | kick | guard | shoot | ultimate
    facing: 1, // 1 = right, -1 = left
    walkPhase: 0,
    attackPhase: 0,
    kickPhase: 0,
    shieldAlpha: 0,
    transAm: 0,
    weapon: "saber",
    wingSpread: 0.45,
    muzzleFlash: 0
  };

  function ensureGundamSheetImage() {
    const raw = typeof config.sheet === "string" ? config.sheet.trim() : "";
    if (!raw || !SHEET_URL.test(raw)) return null;
    if (gundamSheetImg && gundamSheetSrc === raw) return gundamSheetImg;
    gundamSheetSrc = raw;
    const img = new Image();
    img.decoding = "async";
    img.src = sheetImageUrl(raw);
    gundamSheetImg = img;
    return img;
  }

  function drawGundamSpriteCell(ctx, img, rowIdx, colIdx, dx, dy, dw, dh, flipX = false) {
    if (!img || !img.complete || img.naturalWidth <= 0) return false;
    const cw = img.naturalWidth / SHEET.columns;
    const ch = img.naturalHeight / SHEET.rows;
    const sx = colIdx * cw;
    const sy = rowIdx * ch;
    ctx.save();
    ctx.imageSmoothingEnabled = false;
    if (flipX) {
      ctx.translate(dx + dw / 2, dy + dh / 2);
      ctx.scale(-1, 1);
      ctx.drawImage(img, sx, sy, cw, ch, -dw / 2, -dh / 2, dw, dh);
    } else {
      ctx.drawImage(img, sx, sy, cw, ch, dx, dy, dw, dh);
    }
    ctx.restore();
    return true;
  }

  /* ── HD Pixel-Art Coding Workstation Drawer (Desk + Glowing Monitor + RGB Keyboard + Coffee) ── */
  function getActiveWorkKind() {
    const isBusy = working || monitorTelemetry?.isWorking === true;
    if (!isBusy || drag !== null || activeAutoAction === "gundam-ultimate" || activeAutoAction === "chibi-fullscreen-skill") {
      return null;
    }
    const steps = Array.isArray(monitorTelemetry?.liveSteps)
      ? monitorTelemetry.liveSteps
      : Array.isArray(monitorTelemetry?.activeConversation?.steps)
        ? monitorTelemetry.activeConversation.steps
        : [];
    const last = steps[steps.length - 1];
    return String(last?.kind || "edit").toLowerCase();
  }

  function drawPixelCodingDesk(ctx, cx, bottomY, deskW, t, workKind) {
    const isRadar = workKind === "search" || workKind === "read" || workKind === "plan";
    const px = (n) => Math.round(n);
    const left = px(cx - deskW / 2);
    const deskY = px(bottomY - 18);

    ctx.save();
    ctx.imageSmoothingEnabled = false;

    // 1. Sleek dark pixel workstation desk + neon cyan edge strip
    ctx.fillStyle = "#0f172a";
    ctx.fillRect(left, deskY, px(deskW), 14);
    ctx.fillStyle = "#1e293b";
    ctx.fillRect(left + 2, deskY + 2, px(deskW - 4), 10);
    ctx.fillStyle = isRadar ? "#a78bfa" : "#38bdf8";
    ctx.fillRect(left + 2, deskY, px(deskW - 4), 2);
    ctx.fillStyle = "#090d16";
    ctx.fillRect(left + 5, deskY + 14, 5, 6);
    ctx.fillRect(left + px(deskW) - 10, deskY + 14, 5, 6);

    // 2. Glowing Pixel Monitor / Laptop right in front of the pet
    const monW = px(deskW * 0.54);
    const monH = px(Math.max(24, deskW * 0.3));
    const monX = px(cx - monW / 2 - 4);
    const monY = px(deskY - monH - 2);
    ctx.shadowColor = isRadar ? "#a78bfa" : "#38bdf8";
    ctx.shadowBlur = 10;
    ctx.fillStyle = "#0b1120";
    ctx.fillRect(monX - 2, monY - 2, monW + 4, monH + 4);
    ctx.shadowBlur = 0;
    ctx.strokeStyle = isRadar ? "#818cf8" : "#38bdf8";
    ctx.lineWidth = 1.5;
    ctx.strokeRect(monX - 1.5, monY - 1.5, monW + 3, monH + 3);
    ctx.fillStyle = "#475569";
    ctx.fillRect(px(monX + monW / 2 - 4), deskY - 3, 8, 4);

    // Animated screen contents (scrolling syntax-highlighted code lines OR holographic scan beam)
    ctx.fillStyle = "#020617";
    ctx.fillRect(monX, monY, monW, monH);
    if (isRadar) {
      const scanY = monY + 2 + Math.floor(((t * 28) % Math.max(8, monH - 6)));
      ctx.fillStyle = "rgba(167, 139, 250, 0.32)";
      ctx.fillRect(monX + 2, scanY, monW - 4, 3);
      ctx.fillStyle = "#c4b5fd";
      for (let row = 0; row < 4; row++) {
        const ly = monY + 4 + row * 5;
        if (ly > monY + monH - 4) break;
        const lw = Math.min(monW - 8, 12 + ((row * 13 + Math.floor(t * 6)) % Math.max(10, monW - 16)));
        ctx.fillRect(monX + 4, ly, lw, 2);
      }
    } else {
      const codeColors = ["#38bdf8", "#34d399", "#f472b6", "#facc15", "#a78bfa"];
      const scrollTick = Math.floor(t * 7);
      for (let line = 0; line < 5; line++) {
        const ly = monY + 3 + line * 4.4;
        if (ly > monY + monH - 4) break;
        const indent = ((line + scrollTick) % 3) * 4;
        const maxBar = Math.max(8, monW - 10 - indent);
        const typingFrac = line === 4 ? ((t * 5) % 1) : 1;
        const barW = Math.max(4, px((8 + ((line * 17 + scrollTick * 7) % maxBar)) * typingFrac));
        ctx.fillStyle = codeColors[(line + scrollTick) % codeColors.length];
        ctx.fillRect(monX + 4 + indent, px(ly), Math.min(maxBar, barW), 2.5);
      }
      if (Math.floor(t * 6) % 2 === 0) {
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(monX + monW - 8, monY + monH - 6, 3, 3);
      }
    }

    // 3. Animated RGB Mechanical Keyboard with rapid keystroke flashes
    const kbW = px(monW * 0.84);
    const kbX = px(monX + (monW - kbW) / 2);
    const kbY = deskY + 3;
    ctx.fillStyle = "#020617";
    ctx.fillRect(kbX, kbY, kbW, 6);
    const activeKey = Math.floor(t * 18) % 6;
    for (let k = 0; k < 6; k++) {
      const kx = kbX + 2 + k * Math.floor((kbW - 4) / 6);
      ctx.fillStyle = k === activeKey ? "#ffffff" : k % 2 === 0 ? "#38bdf8" : "#a855f7";
      ctx.fillRect(kx, kbY + 1, 3, 2);
      ctx.fillStyle = k === (activeKey + 3) % 6 ? "#fde047" : "#334155";
      ctx.fillRect(kx, kbY + 4, 3, 1.5);
    }

    // 4. Steaming Pixel Coffee Mug on the right side of the desk
    const mugX = px(monX + monW + 7);
    const mugY = deskY - 9;
    ctx.fillStyle = "#f8fafc";
    ctx.fillRect(mugX, mugY, 9, 9);
    ctx.fillStyle = "#f59e0b";
    ctx.fillRect(mugX + 1, mugY + 2, 7, 3);
    ctx.fillStyle = "#cbd5e1";
    ctx.fillRect(mugX + 9, mugY + 2, 2, 5);
    const steamOff = Math.floor(t * 4) % 4;
    ctx.fillStyle = "rgba(226, 232, 240, 0.72)";
    ctx.fillRect(mugX + 2, mugY - 3 - steamOff, 2, 2);
    ctx.fillRect(mugX + 5, mugY - 5 - ((steamOff + 2) % 4), 2, 2);

    // 5. Floating Pixel Code Sparks (< />, { }, ⚡) drifting upward above monitor
    const glyphs = isRadar ? ["🔍", "✦", "◈"] : ["</>", "{ }", "⚡"];
    ctx.font = "700 9px monospace";
    ctx.textAlign = "center";
    for (let g = 0; g < 2; g++) {
      const cycle = (t * 0.9 + g * 0.5) % 1;
      const gx = monX + monW * (0.25 + g * 0.5) + Math.sin(t * 4 + g) * 6;
      const gy = monY - 4 - cycle * 22;
      ctx.globalAlpha = (1 - cycle) * 0.9;
      ctx.fillStyle = g === 0 ? "#38bdf8" : "#34d399";
      ctx.fillText(glyphs[(Math.floor(t) + g) % glyphs.length], px(gx), px(gy));
    }

    ctx.restore();
  }

  let deskRaf;
  let lastDeskPaintAt = 0;
  function renderNonGundamDeskFrame(now) {
    if (disposed || isGundamPet()) {
      deskCanvas.hidden = true;
      deskRaf = undefined;
      return;
    }
    if (now - lastDeskPaintAt < PET_CANVAS_FRAME_MS - 1) {
      deskRaf = requestAnimationFrame(renderNonGundamDeskFrame);
      return;
    }
    lastDeskPaintAt = now;
    const workKind = getActiveWorkKind();
    if (!workKind) {
      deskCanvas.hidden = true;
      deskRaf = undefined;
      return;
    }
    deskCanvas.hidden = false;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const cssW = Math.max(110, Math.round(width * 1.12));
    const cssH = Math.max(66, Math.round(height * 0.58));
    if (deskCanvas.width !== Math.round(cssW * dpr) || deskCanvas.height !== Math.round(cssH * dpr)) {
      deskCanvas.width = Math.round(cssW * dpr);
      deskCanvas.height = Math.round(cssH * dpr);
    }
    const ctx = deskCanvas.getContext("2d");
    if (ctx) {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, cssW, cssH);
      drawPixelCodingDesk(ctx, cssW * 0.5, cssH - 4, cssW * 0.82, now * 0.001, workKind);
    }
    deskRaf = requestAnimationFrame(renderNonGundamDeskFrame);
  }

  function syncDeskOverlay() {
    if (disposed || isGundamPet()) {
      deskCanvas.hidden = true;
      if (deskRaf !== undefined) { cancelAnimationFrame(deskRaf); deskRaf = undefined; }
      return;
    }
    if (getActiveWorkKind()) {
      if (deskRaf === undefined) deskRaf = requestAnimationFrame(renderNonGundamDeskFrame);
    } else {
      deskCanvas.hidden = true;
      if (deskRaf !== undefined) { cancelAnimationFrame(deskRaf); deskRaf = undefined; }
    }
  }

  function syncGundamRigVisibility() {
    const active = isGundamPet();
    if (active) ensureGundamSheetImage();
    pet.dataset.mechaRig = active ? "true" : "false";
    mechaCanvas.hidden = !active;
    if (active) {
      deskCanvas.hidden = true;
      if (deskRaf !== undefined) { cancelAnimationFrame(deskRaf); deskRaf = undefined; }
      if (rigRaf === undefined && !disposed) {
        rigRaf = requestAnimationFrame(renderGundamRigFrame);
      }
    } else {
      if (rigRaf !== undefined) {
        cancelAnimationFrame(rigRaf);
        rigRaf = undefined;
        mechaCanvas.width = 0;
        mechaCanvas.height = 0;
      }
      syncDeskOverlay();
    }
  }

  function renderGundamRigFrame(now) {
    if (disposed || !isGundamPet()) {
      rigRaf = undefined;
      return;
    }
    if (now - lastRigPaintAt < PET_CANVAS_FRAME_MS - 1) {
      rigRaf = requestAnimationFrame(renderGundamRigFrame);
      return;
    }
    lastRigPaintAt = now;
    const img = ensureGundamSheetImage();
    if (!img || !img.complete || img.naturalWidth <= 0) {
      pet.dataset.mechaRig = "false";
      rigRaf = requestAnimationFrame(renderGundamRigFrame);
      return;
    }
    pet.dataset.mechaRig = "true";

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const cssW = Math.max(126, Math.round(width * 1.22));
    const cssH = Math.max(126, Math.round(height * 1.22));
    const targetW = Math.round(cssW * dpr);
    const targetH = Math.round(cssH * dpr);
    if (mechaCanvas.width !== targetW || mechaCanvas.height !== targetH) {
      mechaCanvas.width = targetW;
      mechaCanvas.height = targetH;
    }
    const ctx = mechaCanvas.getContext("2d");
    if (ctx) {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, cssW, cssH);
      ctx.imageSmoothingEnabled = false;

      const t = now * 0.001;
      if (transient === "running-right") rigState.facing = 1;
      else if (transient === "running-left") rigState.facing = -1;

      const workKind = getActiveWorkKind();
      const mode = rigState.mode;
      const isRunningNow =
        mode === "run" ||
        mode === "walk" ||
        transient === "running-right" ||
        transient === "running-left";
      const isCodingAtDesk = Boolean(workKind) && !isRunningNow && mode !== "fly" && mode !== "ultimate" && drag === null;
      const isAerial = mode === "fly" || mode === "dash" || mode === "ultimate" || drag !== null;
      const transAm = rigState.transAm;

      const drawW = width * 0.96;
      const drawH = height * 0.96;
      const oy = (cssH - drawH) / 2;
      const cw = img.naturalWidth / SHEET.columns;
      const ch = img.naturalHeight / SHEET.rows;

      if (!isAerial) {
        ctx.save();
        ctx.fillStyle = "rgba(2, 6, 23, 0.34)";
        ctx.beginPath();
        ctx.ellipse(cssW * 0.5, oy + drawH * 0.92, drawW * 0.3, drawH * 0.048, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      if (transAm > 0.1 || mode === "ultimate" || mode === "fly" || mode === "dash") {
        ctx.save();
        const auraR = drawW * (0.48 + transAm * 0.14);
        const ag = ctx.createRadialGradient(cssW * 0.5, cssH * 0.52, 6, cssW * 0.5, cssH * 0.52, auraR);
        if (transAm > 0.35) {
          ag.addColorStop(0, `rgba(244, 63, 94, ${0.42 * transAm})`);
          ag.addColorStop(0.55, `rgba(250, 204, 21, ${0.26 * transAm})`);
          ag.addColorStop(1, "rgba(244, 63, 94, 0)");
        } else {
          ag.addColorStop(0, "rgba(56, 189, 248, 0.3)");
          ag.addColorStop(1, "rgba(56, 189, 248, 0)");
        }
        ctx.fillStyle = ag;
        ctx.beginPath();
        ctx.arc(cssW * 0.5, cssH * 0.52, auraR, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // TRUE DIRECTIONAL SPRITESHEET RENDERING:
      // Row 1 = side-profile running RIGHT, Row 2 = side-profile running LEFT,
      // Row 7 = sitting/typing at desk, Row 8 = Golden Wing Overdrive!
      let rowIdx = 0;
      let colCount = 6;
      let speedHz = 4;
      let flipX = false;
      let hoverY = Math.sin(t * 3.0) * 2.2;
      let rot = 0;

      if (isRunningNow) {
        rowIdx = rigState.facing >= 0 ? 1 : 2;
        colCount = 8;
        speedHz = mode === "run" ? 13 : 9;
        hoverY = -Math.abs(Math.sin(t * 14)) * 5;
        rot = rigState.facing * 0.065;
      } else if (isCodingAtDesk) {
        rowIdx = 7;
        colCount = 6;
        speedHz = 9;
        hoverY = 6 + Math.sin(t * 16) * 1.4;
        rot = Math.sin(t * 12) * 0.025;
      } else if (mode === "fly" || mode === "dash" || drag !== null) {
        rowIdx = rigState.facing >= 0 ? 1 : 2;
        colCount = 8;
        speedHz = 11;
        hoverY = Math.sin(t * 6.5) * 6 - 7;
        rot = mode === "dash" ? rigState.facing * 0.14 : rigState.facing * 0.07;
      } else if (mode === "ultimate") {
        rowIdx = 8;
        colCount = 6;
        speedHz = 14;
        flipX = rigState.facing < 0;
        hoverY = -10 + Math.sin(t * 28) * 2;
      } else {
        rowIdx = 0;
        colCount = 6;
        speedHz = 4;
        flipX = rigState.facing < 0;
      }

      const colIdx = Math.floor(t * speedHz) % colCount;
      ctx.save();
      ctx.translate(cssW * 0.5, oy + drawH * 0.5 + hoverY);
      ctx.rotate(rot);
      if (flipX) ctx.scale(-1, 1);
      ctx.drawImage(img, colIdx * cw, rowIdx * ch, cw, ch, -drawW / 2, -drawH / 2, drawW, drawH);

      // Directional pixel thruster burst trailing behind Gundam when running or flying!
      if (isRunningNow || mode === "fly" || mode === "dash") {
        const backDir = -rigState.facing;
        const fl = Math.round(10 + Math.sin(t * 40) * 4);
        ctx.fillStyle = "#38bdf8";
        ctx.fillRect(Math.round(backDir * drawW * 0.24 - 4), Math.round(drawH * 0.24), Math.round(backDir * fl), 6);
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(Math.round(backDir * drawW * 0.24 - 2), Math.round(drawH * 0.25), Math.round(backDir * fl * 0.55), 3);
      }
      ctx.restore();

      // Render HD Pixel-Art Computer Desk right in front of Gundam whenever Antigravity is coding/working!
      if (isCodingAtDesk) {
        drawPixelCodingDesk(ctx, cssW * 0.5, oy + drawH * 0.96, drawW * 0.92, t, workKind);
      }
    }
    rigRaf = requestAnimationFrame(renderGundamRigFrame);
  }

  let autoScheduleTimer;
  let autoActionRaf;
  let autoActionEndTimer;
  let bubbleTimer;
  let skillCanvasRaf;
  let activeAutoAction = null;
  let lastAutoActionId = "";
  let lastUltimateAt = 0;
  let lastTapAt = 0;

  function showBubble(text, durationMs = 2600) {
    if (disposed || !text) return;
    clearTimeout(bubbleTimer);
    petBubble.textContent = text;
    petBubble.classList.toggle("is-mecha", isGundamPet());
    petBubble.classList.add("is-visible");
    bubbleTimer = setTimeout(() => {
      petBubble.classList.remove("is-visible");
    }, durationMs);
  }

  function spawnParticle(glyph, opts = {}) {
    if (disposed || reducedMotion.matches) return;
    const node = make("span", `amd-pet-particle${opts.kind ? ` is-${opts.kind}` : ""}`, petFxLayer);
    if (glyph) node.textContent = glyph;
    const x0 = opts.x0 ?? (Math.random() * 44 - 22);
    const y0 = opts.y0 ?? (Math.random() * 24 - 12);
    const x1 = opts.x1 ?? (x0 + (Math.random() * 54 - 27));
    const y1 = opts.y1 ?? (y0 - 38 - Math.random() * 28);
    node.style.setProperty("--px0", `${Math.round(x0)}px`);
    node.style.setProperty("--py0", `${Math.round(y0)}px`);
    node.style.setProperty("--px1", `${Math.round(x1)}px`);
    node.style.setProperty("--py1", `${Math.round(y1)}px`);
    if (opts.color) node.style.color = opts.color;
    setTimeout(() => node.remove(), opts.durationMs || 1200);
  }

  function clearSkillCanvas() {
    if (skillCanvasRaf !== undefined) {
      cancelAnimationFrame(skillCanvasRaf);
      skillCanvasRaf = undefined;
    }
    skillCanvas.width = 0;
    skillCanvas.height = 0;
    skillCanvas.hidden = true;
  }

  function stopAutoAction() {
    clearTimeout(autoActionEndTimer);
    autoActionEndTimer = undefined;
    if (autoActionRaf !== undefined) {
      cancelAnimationFrame(autoActionRaf);
      autoActionRaf = undefined;
    }
    rigState.mode = "idle";
    rigState.attackPhase = 0;
    rigState.kickPhase = 0;
    rigState.shieldAlpha = 0;
    rigState.transAm = 0;
    rigState.weapon = "saber";
    rigState.wingSpread = 0.45;
    if (activeAutoAction !== null) {
      activeAutoAction = null;
      delete pet.dataset.petAction;
      sprite.style.removeProperty("--pet-action-x");
      sprite.style.removeProperty("--pet-action-y");
      sprite.style.removeProperty("--pet-action-sx");
      sprite.style.removeProperty("--pet-action-sy");
      sprite.style.removeProperty("--pet-action-rot");
      if (drag === null) {
        transient = null;
        refresh();
      }
    }
    clearSkillCanvas();
  }

  function canRunAutonomousAction(manual = false) {
    if (disposed || reducedMotion.matches) return false;
    if (!manual && config.autonomousActions === false) return false;
    if (!manual && config.force !== "auto") return false;
    if (drag !== null || badgeDrag !== null || menuOpen || replyState !== null || chatOpen) return false;
    if (!manual && (hovering || working)) return false;
    return true;
  }

  function runPatrolRun() {
    const goRight = x < window.innerWidth * 0.3 ? true : x > window.innerWidth * 0.7 ? false : Math.random() > 0.5;
    const dist = 140 + Math.random() * 240;
    const targetX = clampAnchor(goRight ? x + dist : x - dist, 12, maxX() - 12);
    if (Math.abs(targetX - x) < 36) return runPlayfulJump();

    activeAutoAction = "patrol-run";
    transient = targetX > x ? "running-right" : "running-left";
    refresh();
    const startX = x;
    const startTime = performance.now();
    const durationMs = Math.max(950, Math.min(2400, Math.abs(targetX - startX) * 6.5));
    let lastDust = 0;

    const step = (now) => {
      if (disposed || activeAutoAction !== "patrol-run" || drag !== null) return;
      const t = Math.min(1, (now - startTime) / durationMs);
      const eased = t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2;
      place(startX + (targetX - startX) * eased, y);
      if (now - lastDust > 190) {
        lastDust = now;
        spawnParticle("", {
          kind: "dust",
          x0: targetX > startX ? -width * 0.25 : width * 0.25,
          y0: height * 0.34,
          x1: targetX > startX ? -width * 0.45 : width * 0.45,
          y1: height * 0.2,
          durationMs: 550
        });
      }
      if (t < 1) autoActionRaf = requestAnimationFrame(step);
      else {
        report();
        stopAutoAction();
      }
    };
    autoActionRaf = requestAnimationFrame(step);
  }

  function runPlayfulJump() {
    activeAutoAction = "playful-jump";
    transient = "jumping";
    refresh();
    const hops = 2 + (Math.random() > 0.5 ? 1 : 0);
    const hopMs = 560;
    const totalMs = hops * hopMs;
    const startTime = performance.now();
    let sparkCount = 0;

    const step = (now) => {
      if (disposed || activeAutoAction !== "playful-jump" || drag !== null) return;
      const elapsed = now - startTime;
      const hopIdx = Math.floor(elapsed / hopMs);
      const localT = (elapsed % hopMs) / hopMs;
      const arc = Math.sin(localT * Math.PI);
      const lift = -arc * 48;
      const sy = localT < 0.14 || localT > 0.86 ? 0.88 : 1 + arc * 0.1;
      const sx = 2 - sy;
      sprite.style.setProperty("--pet-action-y", `${lift.toFixed(1)}px`);
      sprite.style.setProperty("--pet-action-sx", sx.toFixed(3));
      sprite.style.setProperty("--pet-action-sy", sy.toFixed(3));
      if (hopIdx >= sparkCount && localT > 0.45) {
        sparkCount = hopIdx + 1;
        spawnParticle(Math.random() > 0.5 ? "✨" : "⭐", { y0: -28, y1: -72, durationMs: 900 });
      }
      if (elapsed < totalMs) autoActionRaf = requestAnimationFrame(step);
      else stopAutoAction();
    };
    autoActionRaf = requestAnimationFrame(step);
  }

  function runSitPlay() {
    const profile = currentPetProfile();
    const prop = profile.sitProps[Math.floor(Math.random() * profile.sitProps.length)];
    activeAutoAction = "sit-play";
    pet.dataset.petAction = "sit-play";
    transient = "waiting";
    refresh();
    showBubble(prop, 3400);
    const glyph = prop.split(" ")[0] || "✨";
    spawnParticle(glyph, { x0: 14, y0: -18, x1: 26, y1: -64, durationMs: 1300 });
    autoActionEndTimer = setTimeout(() => {
      if (activeAutoAction === "sit-play") {
        spawnParticle("♪", { x0: -14, y0: -16, x1: -28, y1: -58, durationMs: 1200 });
      }
      autoActionEndTimer = setTimeout(stopAutoAction, 1700);
    }, 1800);
  }

  function runGreetWave() {
    const profile = currentPetProfile();
    const msg = profile.greetings[Math.floor(Math.random() * profile.greetings.length)];
    activeAutoAction = "greet-wave";
    transient = "waving";
    refresh();
    showBubble(msg, 2800);
    spawnParticle("👋", { x0: 18, y0: -22, x1: 30, y1: -62, durationMs: 1000 });
    autoActionEndTimer = setTimeout(stopAutoAction, 2600);
  }

  function runCheerDance() {
    const profile = currentPetProfile();
    activeAutoAction = "cheer-dance";
    pet.dataset.petAction = "cheer-dance";
    transient = "review";
    refresh();
    showBubble(profile.cheerText, 2800);
    const icons = ["✨", "🎉", "⭐", "💫"];
    for (let i = 0; i < 4; i++) {
      setTimeout(() => {
        if (activeAutoAction === "cheer-dance") {
          spawnParticle(icons[i % icons.length], {
            x0: (i - 1.5) * 18,
            y0: -18,
            x1: (i - 1.5) * 34,
            y1: -76,
            durationMs: 1100
          });
        }
      }, i * 320);
    }
    autoActionEndTimer = setTimeout(stopAutoAction, 2700);
  }

  function runPowerNap() {
    activeAutoAction = "power-nap";
    pet.dataset.petAction = "power-nap";
    transient = "idle";
    refresh();
    let count = 0;
    const puff = () => {
      if (activeAutoAction !== "power-nap") return;
      spawnParticle(count % 2 === 0 ? "Z" : "z", {
        x0: 14,
        y0: -24,
        x1: 34,
        y1: -72,
        color: "#93c5fd",
        durationMs: 1400
      });
      count += 1;
      if (count < 4) autoActionEndTimer = setTimeout(puff, 950);
      else autoActionEndTimer = setTimeout(stopAutoAction, 900);
    };
    puff();
  }

  /* ── Gundam RX-Zero Monster Combat Arena & Cinematic Skills ── */
  function openSkillCanvas() {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    skillCanvas.width = Math.round(vw * dpr);
    skillCanvas.height = Math.round(vh * dpr);
    skillCanvas.hidden = false;
    const ctx = skillCanvas.getContext("2d");
    if (ctx) ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { ctx, vw, vh };
  }

  /* ── Fullscreen Cinematic Skill VFX Engine (12 Signature Skills — Zero Monsters!) ── */
  const PET_SKILL_THEMES = {
    "chibi-aoi": {
      kind: "matrix", title: "CYBER MATRIX OVERCLOCK!!",
      bubble: "💻 Cyber Matrix Overclock · Sóng dữ liệu toàn màn hình!",
      colors: ["#22d3ee", "#34d399", "#818cf8"]
    },
    "chibi-hana": {
      kind: "sakura", title: "SAKURA PETAL TEMPEST!!",
      bubble: "🌸 Cơn mưa Hoa anh đào · Làn gió Sakura toàn màn hình!",
      colors: ["#f472b6", "#c084fc", "#fde68a"]
    },
    "chibi-momo": {
      kind: "hearts", title: "PASTEL STARLIGHT PARADE!!",
      bubble: "💖 Vũ điệu Trái tim & Ánh sao rực rỡ toàn màn hình!",
      colors: ["#fb7185", "#f472b6", "#fde047"]
    },
    "chibi-luna": {
      kind: "lunar", title: "CELESTIAL CRESCENT AURORA!!",
      bubble: "🌙 Cực quang Trăng khuyết · Bầu trời sao huyền ảo!",
      colors: ["#a78bfa", "#60a5fa", "#e2e8f0"]
    },
    "chibi-yuki": {
      kind: "frost", title: "DIAMOND FROST CRYSTAL NOVA!!",
      bubble: "❄️ Tuyệt kỹ Pha lê Tuyết · Bão tuyết lấp lánh toàn màn hình!",
      colors: ["#7dd3fc", "#e0f2fe", "#a5f3fc"]
    },
    "chibi-sora": {
      kind: "meteor", title: "METEOR SHOWER GALAXY!!",
      bubble: "🌠 Mưa Sao băng Ngân hà · Bầu trời tinh tú tỏa sáng!",
      colors: ["#38bdf8", "#fde047", "#c084fc"]
    },
    "chibi-kaito": {
      kind: "equalizer", title: "NEON SOUNDWAVE EQUALIZER!!",
      bubble: "🎵 Sóng âm Neon Overdrive · Nhịp điệu rực sáng!",
      colors: ["#38bdf8", "#f43f5e", "#a855f7"]
    },
    "chibi-leo": {
      kind: "solar", title: "SOLAR AEGIS CONSTELLATION!!",
      bubble: "☀️ Vầng Hào quang Hoàng kim · Ánh sáng Hiệp sĩ!",
      colors: ["#f59e0b", "#fde047", "#fb7185"]
    },
    "chibi-haru": {
      kind: "firefly", title: "EMERALD WIND & FIREFLY GROVE!!",
      bubble: "🌿 Gió Ngọc lục bảo & Đom đóm ánh vàng toàn màn hình!",
      colors: ["#34d399", "#bef264", "#fde047"]
    },
    "chibi-ren": {
      kind: "arcane", title: "ARCANE STARFIRE RITUAL!!",
      bubble: "🔮 Ma trận Tinh tú · Triệu hồi ánh sao toàn màn hình!",
      colors: ["#c084fc", "#f59e0b", "#38bdf8"]
    },
    "rocky": {
      kind: "prism", title: "QUANTUM PRISM SUPERNOVA!!",
      bubble: "✨ Lăng kính Lượng tử · Ánh sáng đa sắc toàn màn hình!",
      colors: ["#38bdf8", "#a855f7", "#facc15"]
    }
  };

  function spawnBurstParticles(list, cx, cy, count, colors, speed = 240) {
    for (let i = 0; i < count; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = (0.3 + Math.random() * 0.95) * speed;
      list.push({
        x: cx,
        y: cy,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - 45,
        size: 3 + Math.floor(Math.random() * 5),
        color: colors[i % colors.length],
        life: 0,
        maxLife: 0.45 + Math.random() * 0.55
      });
    }
  }

  function stepVfxLists(ctx, dt, particles, rings) {
    ctx.save();
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.life += dt;
      if (p.life >= p.maxLife) { particles.splice(i, 1); continue; }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vy += 120 * dt;
      const a = 1 - p.life / p.maxLife;
      const sz = Math.max(2, Math.round(p.size * (0.4 + a * 0.8)));
      ctx.globalAlpha = a;
      ctx.fillStyle = p.color;
      ctx.shadowColor = p.color;
      ctx.shadowBlur = 10;
      ctx.fillRect(Math.round(p.x - sz / 2), Math.round(p.y - sz / 2), sz, sz);
    }
    ctx.restore();
    for (let i = rings.length - 1; i >= 0; i--) {
      const r = rings[i];
      r.life += dt;
      if (r.life >= r.maxLife) { rings.splice(i, 1); continue; }
      const p = r.life / r.maxLife;
      ctx.save();
      ctx.strokeStyle = r.color;
      ctx.globalAlpha = 1 - p;
      ctx.shadowColor = r.color;
      ctx.shadowBlur = 16;
      ctx.lineWidth = Math.max(1.5, r.width * (1 - p));
      ctx.beginPath();
      ctx.arc(r.x, r.y, r.maxR * p, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  }

  /** 1. Gundam walks/jogs on foot with animated legs & footstep sparks */
  function runGundamPatrolWalk() {
    activeAutoAction = "gundam-patrol-walk";
    pet.dataset.petAction = "gundam-patrol-walk";
    const goRight = x < window.innerWidth * 0.35 ? true : x > window.innerWidth * 0.65 ? false : Math.random() > 0.5;
    const dist = 190 + Math.random() * 240;
    const startX = x;
    const targetX = clampAnchor(goRight ? x + dist : x - dist, 24, maxX() - 24);
    rigState.facing = targetX >= startX ? 1 : -1;
    rigState.mode = "run";
    rigState.weapon = "saber";
    rigState.wingSpread = 0.5;
    transient = targetX >= startX ? "running-right" : "running-left";
    refresh();
    showBubble("🤖 Tuần tra mặt đất · Hệ thống Zero ổn định!", 2000);

    const startTime = performance.now();
    const durationMs = Math.max(1100, Math.min(2200, Math.abs(targetX - startX) * 5.2));
    let lastDust = 0;

    const step = (now) => {
      if (disposed || activeAutoAction !== "gundam-patrol-walk" || drag !== null) return;
      const t = Math.min(1, (now - startTime) / durationMs);
      const eased = t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2;
      place(startX + (targetX - startX) * eased, y);
      if (now - lastDust > 165) {
        lastDust = now;
        spawnParticle("", {
          kind: "dust",
          x0: rigState.facing > 0 ? -24 : 24,
          y0: height * 0.36,
          x1: rigState.facing > 0 ? -48 : 48,
          y1: height * 0.22,
          durationMs: 460
        });
      }
      if (t < 1) autoActionRaf = requestAnimationFrame(step);
      else { report(); stopAutoAction(); }
    };
    autoActionRaf = requestAnimationFrame(step);
  }

  /** 2. Gundam Aerial GN Patrol */
  function runGundamFly() {
    activeAutoAction = "gundam-fly";
    pet.dataset.petAction = "gundam-fly";
    const startX = x;
    const startY = y;
    const targetX = clampAnchor(Math.random() * Math.max(80, maxX() - 40) + 20, 16, maxX() - 16);
    const targetY = clampAnchor(Math.random() * Math.max(80, maxY() * 0.62) + 24, 16, maxY() - 16);
    rigState.facing = targetX >= startX ? 1 : -1;
    rigState.mode = "fly";
    rigState.wingSpread = 0.85;
    transient = targetX >= startX ? "running-right" : "running-left";
    refresh();
    showBubble("🚀 Phản lực GN · Tuần tra không trung!", 2200);

    const startTime = performance.now();
    const durationMs = 2000;
    let lastThruster = 0;

    const step = (now) => {
      if (disposed || activeAutoAction !== "gundam-fly" || drag !== null) return;
      const t = Math.min(1, (now - startTime) / durationMs);
      const eased = t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2;
      const arcY = -Math.sin(t * Math.PI) * 58;
      place(startX + (targetX - startX) * eased, startY + (targetY - startY) * eased + arcY);
      if (now - lastThruster > 65) {
        lastThruster = now;
        spawnParticle("", {
          kind: "thruster",
          x0: targetX >= startX ? -width * 0.28 : width * 0.28,
          y0: height * 0.25,
          x1: targetX >= startX ? -width * 0.68 : width * 0.68,
          y1: height * 0.45,
          durationMs: 420
        });
      }
      if (t < 1) autoActionRaf = requestAnimationFrame(step);
      else { report(); stopAutoAction(); }
    };
    autoActionRaf = requestAnimationFrame(step);
  }

  /**
   * 3. FULLSCREEN GUNDAM ULTIMATE SKILL: "ZERO SYSTEM OVERDRIVE · WING ZERO AURORA NOVA"
   * Pure cinematic fullscreen light spectacle (no monsters!).
   */
  function getLivePetCenter() {
    try {
      const rect = pet.getBoundingClientRect();
      if (rect && rect.width > 0 && rect.height > 0) {
        return { cx: rect.left + rect.width / 2, cy: rect.top + rect.height / 2 };
      }
    } catch {}
    return { cx: x + width / 2, cy: y + height / 2 };
  }

  function runGundamFullscreenUltimate() {
    if (disposed || reducedMotion.matches) return;
    if (config.allowFullscreenSkill === false) {
      runGundamFly();
      return;
    }

    stopAutoAction();
    activeAutoAction = "gundam-ultimate";
    pet.dataset.petAction = "gundam-ultimate";
    transient = "review";
    refresh();
    lastUltimateAt = Date.now();
    showBubble("⚡ ZERO SYSTEM OVERDRIVE: WING ZERO AURORA NOVA!!", 3600);

    const { ctx, vw, vh } = openSkillCanvas();
    if (!ctx) { stopAutoAction(); return; }

    let { cx: originX, cy: originY } = getLivePetCenter();
    let aimRight = originX < vw * 0.55;
    rigState.facing = aimRight ? 1 : -1;
    rigState.mode = "ultimate";
    rigState.weapon = "rifle";
    rigState.transAm = 1;
    rigState.wingSpread = 1.2;

    const feathers = Array.from({ length: 64 }, () => ({
      x: Math.random() * vw,
      y: Math.random() * vh,
      vx: (Math.random() - 0.5) * 115,
      vy: 36 + Math.random() * 92,
      size: 7 + Math.random() * 13,
      rot: Math.random() * Math.PI * 2,
      vrot: (Math.random() - 0.5) * 3.8
    }));
    const particles = [];
    const rings = [];
    let novaBurstDone = false;
    let lastNow = performance.now();
    const startTime = lastNow;
    const totalMs = 3600;

    const frame = (now) => {
      if (disposed || activeAutoAction !== "gundam-ultimate") {
        clearSkillCanvas();
        return;
      }
      const dt = Math.min(0.05, (now - lastNow) / 1000);
      lastNow = now;
      const elapsed = now - startTime;
      const t = Math.min(1, elapsed / totalMs);

      // Continuously follow the pet's live viewport coordinates as it moves or is dragged
      const live = getLivePetCenter();
      const dxOrigin = live.cx - originX;
      const dyOrigin = live.cy - originY;
      originX = live.cx;
      originY = live.cy;
      if (dxOrigin !== 0 || dyOrigin !== 0) {
        for (const r of rings) {
          r.x += dxOrigin;
          r.y += dyOrigin;
        }
      }
      aimRight = rigState.facing >= 0;

      ctx.clearRect(0, 0, vw, vh);

      const envAlpha = t < 0.14 ? t / 0.14 : t > 0.82 ? (1 - t) / 0.18 : 1;
      const bgGrad = ctx.createRadialGradient(originX, originY, 30, vw * 0.5, vh * 0.5, Math.hypot(vw, vh) * 0.72);
      bgGrad.addColorStop(0, `rgba(56, 189, 248, ${0.22 * envAlpha})`);
      bgGrad.addColorStop(0.5, `rgba(244, 63, 94, ${0.12 * envAlpha})`);
      bgGrad.addColorStop(1, `rgba(2, 6, 23, ${0.14 * envAlpha})`);
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, vw, vh);

      // Colossal Luminous Wing Zero Plasma Wings radiating across screen
      const wingSpread = Math.min(1, t / 0.24);
      const wingAlpha = envAlpha * 0.94;
      ctx.save();
      ctx.translate(originX, originY);
      for (const side of [-1, 1]) {
        ctx.save();
        ctx.scale(side, 1);
        for (let w = 0; w < 4; w++) {
          ctx.beginPath();
          const len = (170 + w * 95) * wingSpread;
          const ang = (-0.64 + w * 0.34) * wingSpread;
          ctx.moveTo(10, 0);
          ctx.quadraticCurveTo(len * 0.55, -105 - w * 24, Math.cos(ang) * len, Math.sin(ang) * len - 36);
          ctx.quadraticCurveTo(len * 0.44, 34, 10, 14);
          ctx.closePath();
          const wg = ctx.createLinearGradient(0, 0, len, 0);
          wg.addColorStop(0, `rgba(255, 255, 255, ${wingAlpha})`);
          wg.addColorStop(0.45, `rgba(56, 189, 248, ${wingAlpha * 0.88})`);
          wg.addColorStop(0.8, `rgba(244, 63, 94, ${wingAlpha * 0.35})`);
          wg.addColorStop(1, "rgba(250, 204, 21, 0)");
          ctx.fillStyle = wg;
          ctx.fill();
        }
        ctx.restore();
      }

      // Rotating Zero System Holographic Tactical Mandala around Gundam
      ctx.save();
      ctx.rotate(t * 2.8);
      ctx.strokeStyle = `rgba(56, 189, 248, ${0.78 * envAlpha})`;
      ctx.lineWidth = 2.5;
      ctx.setLineDash([22, 12]);
      ctx.beginPath();
      ctx.arc(0, 0, 120 + wingSpread * 95, 0, Math.PI * 2);
      ctx.stroke();
      ctx.rotate(-t * 5.2);
      ctx.strokeStyle = `rgba(250, 204, 21, ${0.72 * envAlpha})`;
      ctx.setLineDash([12, 16]);
      ctx.beginPath();
      ctx.arc(0, 0, 76 + wingSpread * 55, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
      ctx.restore();

      // 6 Harmonious Fin Funnel Starlight Ribbons orbiting across the whole viewport
      for (let i = 0; i < 6; i++) {
        const a = t * 4.4 + (i * Math.PI * 2) / 6;
        const fx = vw * 0.5 + Math.cos(a) * vw * 0.36;
        const fy = vh * 0.5 + Math.sin(a * 1.3) * vh * 0.32;
        const prevA = a - 0.28;
        const pfx = vw * 0.5 + Math.cos(prevA) * vw * 0.36;
        const pfy = vh * 0.5 + Math.sin(prevA * 1.3) * vh * 0.32;
        ctx.save();
        ctx.strokeStyle = i % 2 === 0 ? `rgba(56, 189, 248, ${0.85 * envAlpha})` : `rgba(250, 204, 21, ${0.85 * envAlpha})`;
        ctx.lineWidth = 6;
        ctx.lineCap = "round";
        ctx.shadowColor = i % 2 === 0 ? "#38bdf8" : "#facc15";
        ctx.shadowBlur = 18;
        ctx.beginPath();
        ctx.moveTo(pfx, pfy);
        ctx.lineTo(fx, fy);
        ctx.stroke();
        ctx.fillStyle = "#ffffff";
        ctx.beginPath();
        ctx.arc(fx, fy, 4.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // Sweeping Dual-Helix Twin Buster Aurora Beam across the entire screen
      if (t >= 0.22 && t <= 0.78) {
        const p2 = (t - 0.22) / 0.56;
        const beamFade = p2 < 0.12 ? p2 / 0.12 : p2 > 0.8 ? (1 - p2) / 0.2 : 1;
        const baseAngle = aimRight ? -0.12 : Math.PI + 0.12;
        const sweepAngle = baseAngle + Math.sin(p2 * Math.PI * 2) * 0.22;
        const beamLen = Math.hypot(vw, vh) * 1.25;
        const endX = originX + Math.cos(sweepAngle) * beamLen;
        const endY = originY + Math.sin(sweepAngle) * beamLen;

        ctx.save();
        ctx.lineCap = "round";
        ctx.strokeStyle = `rgba(56, 189, 248, ${0.42 * beamFade})`;
        ctx.lineWidth = 112 * beamFade;
        ctx.shadowColor = "#38bdf8";
        ctx.shadowBlur = 44;
        ctx.beginPath();
        ctx.moveTo(originX, originY);
        ctx.lineTo(endX, endY);
        ctx.stroke();

        ctx.strokeStyle = `rgba(186, 230, 253, ${0.9 * beamFade})`;
        ctx.lineWidth = 38 * beamFade;
        ctx.beginPath();
        ctx.moveTo(originX, originY);
        ctx.lineTo(endX, endY);
        ctx.stroke();

        ctx.strokeStyle = `rgba(255, 255, 255, ${beamFade})`;
        ctx.lineWidth = 16 * beamFade;
        ctx.beginPath();
        ctx.moveTo(originX, originY);
        ctx.lineTo(endX, endY);
        ctx.stroke();

        for (const phaseOff of [0, Math.PI]) {
          ctx.strokeStyle = `rgba(250, 204, 21, ${0.9 * beamFade})`;
          ctx.lineWidth = 3.2;
          ctx.beginPath();
          const perpX = -Math.sin(sweepAngle);
          const perpY = Math.cos(sweepAngle);
          for (let s = 0; s <= 28; s++) {
            const frac = s / 28;
            const waveOff = Math.sin(frac * 20 - p2 * 24 + phaseOff) * 34 * beamFade;
            const bx = originX + (endX - originX) * frac + perpX * waveOff;
            const by = originY + (endY - originY) * frac + perpY * waveOff;
            if (s === 0) ctx.moveTo(bx, by);
            else ctx.lineTo(bx, by);
          }
          ctx.stroke();
        }
        ctx.restore();
      }

      // Celestial Shockwave Burst across entire screen
      if (t >= 0.45 && !novaBurstDone) {
        novaBurstDone = true;
        rings.push({ x: originX, y: originY, maxR: Math.hypot(vw, vh) * 0.85, width: 18, color: "#38bdf8", life: 0, maxLife: 1.05 });
        rings.push({ x: originX, y: originY, maxR: Math.hypot(vw, vh) * 0.58, width: 12, color: "#facc15", life: 0, maxLife: 0.85 });
        spawnBurstParticles(particles, originX, originY, 56, ["#ffffff", "#38bdf8", "#facc15", "#f43f5e"], 420);
      }

      stepVfxLists(ctx, dt, particles, rings);

      // 64 Drifting Luminous Zero Feathers across full screen
      for (const f of feathers) {
        const fx = (f.x + f.vx * t * 2.4 + vw) % vw;
        const fy = (f.y + f.vy * t * 3.1) % vh;
        ctx.save();
        ctx.translate(fx, fy);
        ctx.rotate(f.rot + f.vrot * t * 3);
        ctx.fillStyle = `rgba(224, 242, 254, ${envAlpha * 0.92})`;
        ctx.shadowColor = "#38bdf8";
        ctx.shadowBlur = 12;
        ctx.beginPath();
        ctx.ellipse(0, 0, f.size * 1.45, f.size * 0.38, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      if (t < 1) skillCanvasRaf = requestAnimationFrame(frame);
      else stopAutoAction();
    };

    skillCanvasRaf = requestAnimationFrame(frame);
  }

  /**
   * 4. FULLSCREEN SIGNATURE SKILL FOR ALL 11 CHIBI & ROCKY PETS!
   * Tailored elemental / celestial / neon fullscreen spectacle for each character.
   */
  function runChibiFullscreenSkill() {
    if (disposed || reducedMotion.matches) return;
    if (config.allowFullscreenSkill === false) {
      runCheerDance();
      return;
    }

    stopAutoAction();
    activeAutoAction = "chibi-fullscreen-skill";
    pet.dataset.petAction = "cheer-dance";
    transient = "review";
    refresh();
    lastUltimateAt = Date.now();

    const petKey = String(config.petId || "rocky").toLowerCase();
    const theme = PET_SKILL_THEMES[petKey] || PET_SKILL_THEMES.rocky;
    const [c1, c2, c3] = theme.colors;
    showBubble(theme.bubble, 3400);

    const { ctx, vw, vh } = openSkillCanvas();
    if (!ctx) { stopAutoAction(); return; }

    let { cx, cy } = getLivePetCenter();
    const elements = Array.from({ length: 84 }, (_, idx) => ({
      x: Math.random() * vw,
      y: Math.random() * vh,
      vx: theme.kind === "meteor" ? 360 + Math.random() * 240 : (Math.random() - 0.5) * 180,
      vy: theme.kind === "matrix" || theme.kind === "frost" ? 130 + Math.random() * 220 : theme.kind === "meteor" ? 210 + Math.random() * 140 : (Math.random() - 0.5) * 160,
      size: 6 + Math.random() * 13,
      rot: Math.random() * Math.PI * 2,
      vrot: (Math.random() - 0.5) * 4.2,
      color: theme.colors[idx % 3],
      glyph: ["0", "1", "⚡", "✦", "λ", "∑"][idx % 6],
      phase: Math.random() * Math.PI * 2
    }));

    const particles = [];
    const rings = [
      { x: cx, y: cy, maxR: Math.hypot(vw, vh) * 0.78, width: 14, color: c1, life: 0, maxLife: 1.15 },
      { x: cx, y: cy, maxR: Math.hypot(vw, vh) * 0.52, width: 10, color: c2, life: 0, maxLife: 0.95 }
    ];
    spawnBurstParticles(particles, cx, cy, 48, [c1, c2, c3, "#ffffff"], 380);

    let lastNow = performance.now();
    const startTime = lastNow;
    const totalMs = 3400;

    const frame = (now) => {
      if (disposed || activeAutoAction !== "chibi-fullscreen-skill") {
        clearSkillCanvas();
        return;
      }
      const dt = Math.min(0.05, (now - lastNow) / 1000);
      lastNow = now;
      const t = Math.min(1, (now - startTime) / totalMs);
      const env = t < 0.14 ? t / 0.14 : t > 0.8 ? (1 - t) / 0.2 : 1;

      // Continuously follow the pet's live center so rings & sacred circles stay locked on it
      const live = getLivePetCenter();
      const dxC = live.cx - cx;
      const dyC = live.cy - cy;
      cx = live.cx;
      cy = live.cy;
      if (dxC !== 0 || dyC !== 0) {
        for (const r of rings) {
          r.x += dxC;
          r.y += dyC;
        }
      }

      ctx.clearRect(0, 0, vw, vh);

      // Ambient fullscreen celestial wash
      const wash = ctx.createRadialGradient(cx, cy, 24, vw * 0.5, vh * 0.5, Math.hypot(vw, vh) * 0.72);
      wash.addColorStop(0, `${c1}36`);
      wash.addColorStop(0.5, `${c2}1f`);
      wash.addColorStop(1, "rgba(2, 6, 23, 0)");
      ctx.save();
      ctx.globalAlpha = env;
      ctx.fillStyle = wash;
      ctx.fillRect(0, 0, vw, vh);

      // Aurora / Ribbon wave across top & bottom edges for lunar / firefly / equalizer
      if (theme.kind === "lunar" || theme.kind === "firefly" || theme.kind === "equalizer") {
        ctx.save();
        for (let band = 0; band < 2; band++) {
          ctx.beginPath();
          const baseY = band === 0 ? vh * 0.2 : vh * 0.78;
          ctx.moveTo(0, baseY);
          for (let sx = 0; sx <= vw; sx += 48) {
            const wy = baseY + Math.sin(sx * 0.006 + t * 5 + band * 2.2) * 52;
            ctx.lineTo(sx, wy);
          }
          ctx.strokeStyle = band === 0 ? c1 : c2;
          ctx.shadowColor = band === 0 ? c1 : c2;
          ctx.shadowBlur = 28;
          ctx.lineWidth = 18;
          ctx.globalAlpha = env * 0.34;
          ctx.stroke();
        }
        ctx.restore();
      }

      // Radiant Sacred Circle / Mandala / Starburst around the pet
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(t * 2.2);
      for (let rIdx = 0; rIdx < 3; rIdx++) {
        const rad = (85 + rIdx * 78) * (0.45 + t * 0.75);
        ctx.strokeStyle = rIdx % 2 === 0 ? c1 : c3;
        ctx.shadowColor = c1;
        ctx.shadowBlur = 20;
        ctx.lineWidth = 3 - rIdx * 0.6;
        ctx.setLineDash(rIdx === 1 ? [16, 12] : []);
        ctx.beginPath();
        ctx.arc(0, 0, rad, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.setLineDash([]);
      const rayCount = theme.kind === "frost" ? 6 : 12;
      for (let i = 0; i < rayCount; i++) {
        const a = (i * Math.PI * 2) / rayCount + t * 1.5;
        ctx.strokeStyle = i % 2 === 0 ? c1 : c2;
        ctx.globalAlpha = env * 0.58;
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * 44, Math.sin(a) * 44);
        ctx.lineTo(Math.cos(a) * (180 + t * 220), Math.sin(a) * (180 + t * 220));
        ctx.stroke();
      }
      ctx.restore();

      stepVfxLists(ctx, dt, particles, rings);

      // 84 Signature Fullscreen Elements (petals / hearts / snowflakes / meteors / matrix / fireflies / prisms)
      ctx.globalAlpha = env * 0.92;
      for (const el of elements) {
        const px = ((el.x + el.vx * t * 2.2) % vw + vw) % vw;
        const py = ((el.y + el.vy * t * 2.2) % vh + vh) % vh;
        ctx.save();
        ctx.translate(px, py);
        ctx.rotate(el.rot + el.vrot * t * 2.4);
        ctx.fillStyle = el.color;
        ctx.shadowColor = el.color;
        ctx.shadowBlur = 14;
        if (theme.kind === "matrix") {
          ctx.font = `700 ${Math.round(el.size + 5)}px monospace`;
          ctx.fillText(el.glyph, 0, 0);
        } else if (theme.kind === "meteor") {
          ctx.strokeStyle = el.color;
          ctx.lineWidth = 3.2;
          ctx.beginPath();
          ctx.moveTo(-el.size * 4.5, -el.size * 2.4);
          ctx.lineTo(0, 0);
          ctx.stroke();
          ctx.fillStyle = "#ffffff";
          ctx.beginPath();
          ctx.arc(0, 0, 3.6, 0, Math.PI * 2);
          ctx.fill();
        } else if (theme.kind === "sakura") {
          ctx.beginPath();
          ctx.ellipse(0, 0, el.size * 1.25, el.size * 0.52, 0, 0, Math.PI * 2);
          ctx.fill();
        } else if (theme.kind === "hearts") {
          const s = el.size * 0.55;
          ctx.beginPath();
          ctx.moveTo(0, s * 0.5);
          ctx.bezierCurveTo(-s, -s * 0.4, -s * 1.2, s * 0.9, 0, s * 1.6);
          ctx.bezierCurveTo(s * 1.2, s * 0.9, s, -s * 0.4, 0, s * 0.5);
          ctx.fill();
        } else if (theme.kind === "frost") {
          ctx.strokeStyle = el.color;
          ctx.lineWidth = 2;
          for (let k = 0; k < 3; k++) {
            const ang = (k * Math.PI) / 3;
            ctx.beginPath();
            ctx.moveTo(-Math.cos(ang) * el.size, -Math.sin(ang) * el.size);
            ctx.lineTo(Math.cos(ang) * el.size, Math.sin(ang) * el.size);
            ctx.stroke();
          }
        } else if (theme.kind === "firefly") {
          const glow = 0.45 + 0.55 * Math.sin(t * 14 + el.phase);
          ctx.globalAlpha = env * glow;
          ctx.beginPath();
          ctx.arc(0, 0, el.size * 0.45, 0, Math.PI * 2);
          ctx.fill();
        } else {
          // 4-point starlight diamond (lunar / solar / arcane / prism / equalizer)
          const r = el.size * 0.72;
          ctx.beginPath();
          ctx.moveTo(0, -r);
          ctx.lineTo(r * 0.34, -r * 0.34);
          ctx.lineTo(r, 0);
          ctx.lineTo(r * 0.34, r * 0.34);
          ctx.lineTo(0, r);
          ctx.lineTo(-r * 0.34, r * 0.34);
          ctx.lineTo(-r, 0);
          ctx.lineTo(-r * 0.34, -r * 0.34);
          ctx.closePath();
          ctx.fill();
        }
        ctx.restore();
      }
      ctx.restore();

      if (t < 1) skillCanvasRaf = requestAnimationFrame(frame);
      else stopAutoAction();
    };

    skillCanvasRaf = requestAnimationFrame(frame);
  }

  function triggerSpecialSkill(manual = false) {
    if (!canRunAutonomousAction(manual)) return;
    stopAutoAction();
    if (isGundamPet()) {
      runGundamFullscreenUltimate();
    } else {
      runChibiFullscreenSkill();
    }
  }

  function triggerRandomAutoAction(manual = false) {
    if (!canRunAutonomousAction(manual)) return;
    stopAutoAction();

    const pool = isGundamPet()
      ? [
          { id: "gundam-patrol-walk", fn: runGundamPatrolWalk },
          { id: "gundam-fly", fn: runGundamFly },
          { id: "greet-wave", fn: runGreetWave },
          ...(config.allowFullscreenSkill !== false && (manual || Date.now() - lastUltimateAt > 42000)
            ? [{ id: "gundam-ultimate", fn: runGundamFullscreenUltimate }]
            : [])
        ]
      : [
          { id: "patrol-run", fn: runPatrolRun },
          { id: "playful-jump", fn: runPlayfulJump },
          { id: "sit-play", fn: runSitPlay },
          { id: "greet-wave", fn: runGreetWave },
          { id: "cheer-dance", fn: runCheerDance },
          ...(config.allowFullscreenSkill !== false && (manual || Date.now() - lastUltimateAt > 42000)
            ? [{ id: "chibi-fullscreen-skill", fn: runChibiFullscreenSkill }]
            : [])
        ];

    const filtered = pool.filter((item) => item.id !== lastAutoActionId);
    const chosen = (filtered.length > 0 ? filtered : pool)[
      Math.floor(Math.random() * (filtered.length > 0 ? filtered.length : pool.length))
    ];
    lastAutoActionId = chosen.id;
    chosen.fn();
  }

  function onWorkCompletedCelebration() {
    if (!canRunAutonomousAction(false)) return;
    if (config.allowFullscreenSkill !== false && Date.now() - lastUltimateAt > 36000) {
      if (isGundamPet()) runGundamFullscreenUltimate();
      else runChibiFullscreenSkill();
    } else {
      runCheerDance();
    }
  }

  function scheduleNextAutoAction() {
    clearTimeout(autoScheduleTimer);
    if (disposed) return;
    const delayMs = 4200 + Math.random() * 4300;
    autoScheduleTimer = setTimeout(() => {
      if (canRunAutonomousAction(false) && activeAutoAction === null) {
        triggerRandomAutoAction(false);
      }
      scheduleNextAutoAction();
    }, delayMs);
  }

  // Double-click pet to immediately unleash Gundam Fullscreen Ultimate or Special Dance
  on(pet, "dblclick", (event) => {
    event.preventDefault();
    event.stopPropagation();
    triggerSpecialSkill(true);
  });

  function dispose() {
    if (disposed) return;
    disposed = true;

    clearTimeout(autoScheduleTimer);
    clearTimeout(bubbleTimer);
    if (rigRaf !== undefined) {
      cancelAnimationFrame(rigRaf);
      rigRaf = undefined;
    }
    if (deskRaf !== undefined) {
      cancelAnimationFrame(deskRaf);
      deskRaf = undefined;
    }
    speechQueue.length = 0;
    isQueueSpeaking = false;
    try { window.speechSynthesis?.cancel?.(); } catch {}
    stopAutoAction();
    clearTimeout(frameTimer);
    clearTimeout(momentumTimer);
    clearTimeout(dismissTimer);
    clearTimeout(replyLayoutTimer);
    clearTimeout(badgeClickTimer);
    badgeAnimation?.cancel();
    if (replyFrame !== undefined) cancelAnimationFrame(replyFrame);

    for (const cleanup of cleanups.splice(0)) {
      // One teardown that throws must not strand the rest of them.
      try {
        cleanup();
      } catch {}
    }

    pet.remove();
    skillCanvas.remove();
    monitor.remove();
    tray.remove();
    chat.remove();
    petMenu.remove();
    if (desktop) {
      host.setFocusable?.(false);
      host.setInteractive(false);
    }
  }

  function mount() {
    if (disposed) return;

    document.body.append(skillCanvas, pet, monitor, tray, chat, petMenu);
    applySheet();
    applySize();
    syncGundamRigVisibility();
    renderMonitor();

    const at = data?.at;
    place(
      Number.isFinite(at?.x) ? at.x : maxX() - VIEWPORT_INSET,
      Number.isFinite(at?.y) ? at.y : maxY() - VIEWPORT_INSET
    );

    renderActivity();
    rebuild();
    scheduleNextAutoAction();

    // Immediate arrival showcase so the user sees the upgraded pet alive right away
    setTimeout(() => {
      if (!disposed && activeAutoAction === null && canRunAutonomousAction(true)) {
        triggerSpecialSkill(true);
      }
    }, 1200);

    host.send({ t: "hello", desktop, width: window.innerWidth, height: window.innerHeight });
  }

  if (document.body !== null) mount();
  else on(document, "DOMContentLoaded", mount, { once: true });
}

/* ═══ PART TWO — the sensor ════════════════════════════════════════════════ */

/*
 * Codex drives the pet from its own notification tray, and the tray is filled by
 * the app's own model of what each thread is doing. Antigravity has no tray, so
 * the entries are read off its sidebar instead — but not by guessing at it.
 *
 * Antigravity draws one status mark per row from a single component, and that
 * component is a ladder with the same five outcomes Codex has. From its own
 * bundle:
 *
 *   isArchived              → an archive icon
 *   isPendingUserInteraction→ the tool's icon wrapped in a ping, which is the
 *                             thing that puts [data-testid="attention-dot"] in
 *   isBackgroundWorking     → three bouncing dots in <span aria-label="Loading">
 *   isLoading               → [data-testid="status-loading-spinner"]
 *   isUnread                → [data-testid="status-unread-dot"]
 *   otherwise               → the timestamp, and nothing else
 *
 * which is Vr() in avatar-overlay-native-frame line by line: waiting, then
 * failed, then running, then review, then idle. Antigravity has no
 * conversation-level failure — CascadeRunStatus is only UNSPECIFIED, IDLE,
 * RUNNING, CANCELING, BUSY — so `failed` is the one level with no mark on the
 * row, and it is read off the thread on screen instead.
 *
 * The reading is the only part of the pet that is not Codex's. Everything done
 * with the result is — the priority order, the tone, the labels, the expiries,
 * how many fit in the stack, and the sort.
 */

/** Antigravity's own marks, each one taken from its own row component. */
const ROW = '[data-testid="conversation-row-sidebar"]';
const ROW_LIST = '[data-testid="conversation-list-sidebar"]';
/**
 * A row's name, twice over.
 *
 * Every row is an overlay anchor covering the whole of it — `<a href="/c/{id}"
 * aria-label="{title}">` — over a stack of flex boxes with the visible name in a
 * `span.truncate`. The anchor is the one to read: its label is the thread's title
 * and only ever that, where `span.truncate` is a class the sidebar also uses for
 * section headers and for the workspace line, so the first match inside an unusual
 * row can be something that is not a thread name at all. The span stays as the
 * fallback, for a row shaped in some way this has not seen.
 */
const ROW_LINK = "a[aria-label]";
const ROW_TITLE = "span.truncate";
const ROW_STAMP = "[data-screenshot-volatile]";
const ROW_ATTENTION = '[data-testid="attention-dot"]';
const ROW_WORKING = '[aria-label="Loading"]';
const ROW_SPINNER = '[data-testid="status-loading-spinner"]';
const ROW_UNREAD = '[data-testid="status-unread-dot"]';

/** The stable conversation id Antigravity puts on every row. */
const ROW_ID = "data-cascade-id";

/**
 * The thread on screen, for the one level the sidebar cannot report.
 *
 * `rose-400` is the whole test for a failure: it appears twice in Antigravity's
 * bundle and both are the same string, `Wt()`'s Red case — `text-rose-400
 * bg-rose-400/10` around a 6 px dot — so nothing else in the app can match it.
 * The reply and the sent message are only there to date it: a red dot counts as
 * the thread's state while it is the last of the three, and stops counting when
 * something newer arrives.
 */
const VIEW = '[data-testid="conversation-view"]';
const VIEW_ERROR = '[class*="rose-400"]';
const VIEW_REPLY = '[data-testid="planner-response-text"]';
const VIEW_SENT = '[data-testid="user-input-step"]';

const SUMMARY = '[data-testid="planner-response-text"]';
const COMPOSER = '[data-testid="agent-input-box"]';

/**
 * The composer's own editable, and the button that sends what is in it.
 *
 * `agent-input-box` is a wrapper — a column holding the running-items panel, the
 * model and context pickers and the editable. The editable itself is a
 * contenteditable div labelled `Message input`, and the send button is a real
 * `<button>` that is `disabled` for as long as there is nothing to send. That
 * disabled attribute is the whole reason the pill used to look like it was holding
 * back: Enter alone is not what submits here, and a click that lands on a disabled
 * button does nothing at all — so text has to go in first, and the button has to be
 * waited for.
 */
const COMPOSER_FIELD = '[contenteditable="true"][aria-label="Message input"]';
const SENDING = '[data-testid="send-button"]';

/**
 * A new conversation, under Conversations and under no project.
 *
 * Codex's quick chat is not aimed at a thread. Fr() (native-page 2937) hands the
 * text straight to a create call with `target: { type: "projectless" }` — a brand
 * new conversation belonging to nothing. Antigravity's equivalent is the sidebar's
 * own `<a href="/" data-testid="new-conversation-button" data-shortcut="Ctrl+Shift+O">`,
 * which is projectless for the same reason: it navigates to the root rather than to
 * a project's route, and the project picker under the composer reads "New
 * Conversation" once it has.
 */
const NEW_CHAT = '[data-testid="new-conversation-button"]';

/**
 * The send button while a run is in flight.
 *
 * Antigravity swaps the send button for a cancel button whose tooltip id is
 * this, and swaps it back the moment there is something to send — so a thread
 * that is working while you type at it stops answering here and is reported by
 * its row instead.
 */
const STOPPING = '[data-tooltip-id="input-send-button-cancel-tooltip"]';

/** Host events drive activity. The interval recovers replaced host providers. */
const POLL_INTERVAL_MS = 2000;
const ACTIVITY_COALESCE_MS = 50;

/**
 * How long a list the tray is handed.
 *
 * Codex has no cap at all: Ci() (native-page 1391) returns every notification
 * that has not been dismissed, muted or expired, and the stack scrolls through
 * however many that is — only eight cards exist to draw them on. This is a bound
 * on the sidebar read rather than on the tray, because a sidebar with two hundred
 * conversations in it should not turn into two hundred objects every two seconds.
 */
const MAX_ENTRIES = 32;

/** Mi in avatar-overlay-native-frame: which level outranks which. */
const PRIORITY = { waiting: 0, failed: 1, review: 2, running: 3, idle: 4, greeting: 4 };

/** The key the thread on screen gets when the sidebar cannot name it. */
const CURRENT_KEY = "current";

/** `product.nameShort`: the window title when no thread is on screen. */
const HOST_NAME = "Antigravity";

/**
 * Oi() (native-page 1494) and the four constants at 1566: how long a card lives.
 *
 * A failure is stale after an hour, a question after a day, an unread reply after
 * a week, and a thread that is working now never goes stale at all. Codex needs
 * these because its tray outlives the app; this one needs them because a sidebar
 * keeps a fortnight of history in it and an unread dot from Tuesday is not news.
 */
const EXPIRY_MS = {
  failed: 3600 * 1000,
  waiting: 1440 * 60 * 1000,
  review: 10080 * 60 * 1000
};

/**
 * How a row's own timestamp reads, so an entry can be dated.
 *
 * Antigravity compresses a relative time down to a unit letter — "now", "29m",
 * "6h", "1d", "2w", "3mo", "1y" — and shows it on every row that has an
 * updated-at to show. That is where an entry's age comes from, which is what
 * makes the expiries above mean anything on the first poll after a launch.
 */
const STAMP_MS = {
  m: 60 * 1000,
  h: 3600 * 1000,
  d: 86400 * 1000,
  w: 604800 * 1000,
  mo: 30 * 86400 * 1000,
  y: 365 * 86400 * 1000
};

/** An age in milliseconds from a row's stamp, or null if it has none. */
function ageFromStamp(text) {
  if (text === "now") return 0;
  const match = /^(\d+)\s*(mo|m|h|d|w|y)$/.exec(text);
  if (match === null) return null;
  return Number(match[1]) * STAMP_MS[match[2]];
}

/**
 * When a row was last touched, as far as the row itself will say.
 *
 * A stamp is a unit letter and a number, so this is coarse — every thread from the
 * last minute reads "now" — but it is the sidebar's own answer, and the sidebar's
 * order fills in the rest. A row with no stamp at all falls back to the poll's own
 * clock, which is the same thing Kr() does when a conversation has no
 * `turnStartedAtMs` to give.
 */
function datedAt(read, now) {
  if (typeof read.sortAtMs === "number" && read.sortAtMs > 0) return read.sortAtMs;
  return read.age === null ? now : now - read.age;
}

/* ── Settings ──────────────────────────────────────────────────────────────
 *
 * The three width numbers are Codex's, from avatar-overlay-mascot-size. They are
 * written twice — once here for the panel and once inside petSurface for the
 * clamp — because the surface cannot see anything out here.
 */

const MIN_WIDTH = 88;
const MAX_WIDTH = 300;
const DEFAULT_WIDTH = 148;

let selectedPet = null;
let selectedPetId = plugin.storage.get("selectedPet", "rocky");

const settings = plugin.settings.define({
  library: {
    type: "action",
    label: "Thú cưng của bạn",
    description: "Chọn thú cưng đồng hành hoặc tạo thú cưng mới bằng AI.",
    action: "Chọn hoặc tạo thú cưng",
    onSelect: () => openPetLibrary()
  },
  monitor: {
    type: "boolean",
    label: "Bảng theo dõi Bước, Context & Mức sử dụng",
    description: "Hiển thị bảng kính mờ siêu đẹp ngay cạnh thú cưng để theo dõi trực tiếp các bước Antigravity đang làm, Giới hạn Context và Mức sử dụng.",
    default: true
  },
  monitorCompact: {
    type: "boolean",
    label: "Chế độ gọn 1 dòng cho bảng theo dõi",
    description: "Thu gọn bảng theo dõi thành thanh ngang 1 dòng tối giản.",
    default: false
  },
  autoCompactHandoff: {
    type: "boolean",
    label: "Tự động nén & chuyển hội thoại mới khi gần đầy Context",
    description: "Khi bật và Giới hạn Context chạm ngưỡng, Pet tự đợi AI xong lượt → nén ngữ cảnh thành Handoff Capsule → tạo hội thoại mới → tự điền & tự bấm gửi để chạy tiếp. Tắt để dùng /compact thủ công.",
    default: false
  },
  autoCompactThreshold: {
    type: "number",
    label: "Ngưỡng % Context tự động nén & chuyển hội thoại",
    description: "Phần trăm giới hạn Context để kích hoạt tự động nén & chuyển hội thoại mới (mặc định 85%).",
    default: 85,
    min: 60,
    max: 95
  },
  home: {
    type: "select",
    label: "Vị trí hiển thị",
    description: "Hiển thị nổi trên màn hình máy tính (Desktop) hoặc nằm bên trong cửa sổ Antigravity.",
    default: "desktop",
    options: [
      { value: "desktop", label: "Trên màn hình máy tính (Desktop)" },
      { value: "window", label: "Bên trong cửa sổ Antigravity" }
    ]
  },
  size: {
    type: "number",
    label: "Kích thước thú cưng",
    description: `Chiều rộng thú cưng theo pixel (từ ${MIN_WIDTH} đến ${MAX_WIDTH}).`,
    default: DEFAULT_WIDTH,
    min: MIN_WIDTH,
    max: MAX_WIDTH
  },
  activity: {
    type: "boolean",
    label: "Hiển thị thẻ thông báo hội thoại",
    description: "Hiển thị thẻ hoạt động theo phong cách Codex ngay cạnh thú cưng khi các luồng AI chạy.",
    default: true
  },
  bounce: {
    type: "boolean",
    label: "Hiệu ứng nảy khi kéo thả",
    description: "Cho phép thú cưng lướt nhẹ và bật lại khi kéo thả chạm cạnh màn hình.",
    default: true
  },
  autonomousActions: {
    type: "boolean",
    label: "Cử chỉ tự nhiên sống động (≥5 hành động/con)",
    description: "Cho phép thú cưng tự do chạy tuần tra, nhảy vui, ngồi chơi kèm đạo cụ riêng, vẫy tay, múa xoay hoặc ngủ gật.",
    default: true
  },
  allowFullscreenSkill: {
    type: "boolean",
    label: "Hiệu ứng Skill Toàn Màn Hình (Gundam RX-Zero)",
    description: "Bật hiệu ứng Twin Buster Beam + Fin Funnels quét toàn màn hình (không chặn chuột) khi Gundam tung tuyệt chiêu hoặc double-click.",
    default: true
  },
  voiceAlerts: {
    type: "boolean",
    label: "Giọng nói thông báo đúng giới tính (12 Pets)",
    description: "Phát giọng nói tiếng Việt đặc trưng cho từng thú cưng khi Antigravity cần bạn xác nhận câu hỏi, khi làm xong hoặc khi gặp lỗi.",
    default: true
  },
  readAllMode: {
    type: "boolean",
    label: "Nhân viên AI đọc hết mọi nội dung Antigravity",
    description: "Khi bật, thú cưng đóng vai nhân viên đọc toàn bộ nội dung Antigravity ghi và hiển thị trên màn hình. Tắt đi (hoặc bấm icon loa trên HUD) để chỉ báo khi xong / cần xác nhận.",
    default: true
  },
  sheet: {
    type: "string",
    label: "Ảnh Sprite tùy chỉnh",
    description: "URL ảnh sprite 8 cột × 11 hàng. Để trống sẽ dùng thú cưng đã chọn.",
    default: "",
    placeholder: "https://example.com/pet.webp"
  },
  force: {
    type: "select",
    label: "Giữ trạng thái hoạt ảnh",
    description: "Tự động theo trạng thái AI hoặc cố định một hoạt ảnh để xem.",
    default: "auto",
    options: [
      { value: "auto", label: "Tự động theo AI" },
      { value: "idle", label: "Đang nghỉ" },
      { value: "running", label: "Đang làm việc" },
      { value: "waiting", label: "Chờ bạn phản hồi" },
      { value: "review", label: "Đã sẵn sàng" },
      { value: "failed", label: "Gặp lỗi" },
      { value: "waving", label: "Vẫy tay" },
      { value: "jumping", label: "Nhảy" },
      { value: "running-left", label: "Chạy sang trái" },
      { value: "running-right", label: "Chạy sang phải" }
    ]
  },
  status: {
    type: "note",
    label: "Trạng thái hiện tại",
    read: () => describeStatus()
  }
});

/* The Pets page uses native skill discovery and local, validated pet packages. */
let libraryState = null;
let libraryError = "";
let libraryPage = null;
let libraryRoot = null;
let libraryViewport = null;
let libraryViewportObserver = null;
let libraryButtonHandle = null;
let libraryHref = "";
const libraryHiddenChildren = new Map();
let libraryBusy = false;
let libraryCreating = false;
let libraryRefreshPending = false;
let libraryRefreshing = false;
let libraryRenderSnapshot = null;
let libraryDisposed = false;
let libraryRequest = 0;
let previewState = 0;
let previewTimer;
let petEditor = null;
const previewMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)");

// The v2 animation rows used by petSurface. A preview loops its chosen row;
// browsing it never changes the live companion's agent-driven state.
const PET_PREVIEW_STATES = [
  { id: "idle", label: "Đang nghỉ", row: 0, durations: [1680, 660, 660, 840, 840, 1920] },
  { id: "running", label: "Đang suy luận", row: 7, count: 6, duration: 120, last: 220 },
  { id: "waiting", label: "Chờ bạn phản hồi", row: 6, count: 6, duration: 150, last: 260 },
  { id: "review", label: "Đã sẵn sàng", row: 8, count: 6, duration: 150, last: 280 },
  { id: "waving", label: "Vẫy tay", row: 3, count: 4, duration: 140, last: 280 },
  { id: "jumping", label: "Nhảy vui", row: 4, count: 5, duration: 140, last: 280 },
  { id: "running-right", label: "Chạy sang phải", row: 1, count: 8, duration: 120, last: 220 },
  { id: "running-left", label: "Chạy sang trái", row: 2, count: 8, duration: 120, last: 220 },
  { id: "failed", label: "Gặp lỗi / Tạm dừng", row: 5, count: 8, duration: 140, last: 240 }
];

// Skills' Luminous Symbols outlines at 24px / weight 300 (refresh: 330).
// Embed the same glyphs so these controls also render with Gemini App disabled.
const PET_LIBRARY_ICONS = {
  previous: "M10.454 12 14.527 16.073Q14.735 16.281 14.739 16.595Q14.744 16.91 14.527 17.127Q14.31 17.344 14 17.344Q13.69 17.344 13.473 17.127L8.979 12.633Q8.838 12.492 8.781 12.337Q8.723 12.181 8.723 12Q8.723 11.819 8.781 11.663Q8.838 11.508 8.979 11.367L13.473 6.873Q13.681 6.665 13.995 6.661Q14.31 6.656 14.527 6.873Q14.744 7.09 14.744 7.4Q14.744 7.71 14.527 7.927Z",
  next: "M12.946 12 8.873 7.927Q8.665 7.719 8.661 7.405Q8.656 7.09 8.873 6.873Q9.09 6.656 9.4 6.656Q9.71 6.656 9.927 6.873L14.421 11.367Q14.562 11.508 14.619 11.663Q14.677 11.819 14.677 12Q14.677 12.181 14.619 12.337Q14.562 12.492 14.421 12.633L9.927 17.127Q9.719 17.335 9.405 17.339Q9.09 17.344 8.873 17.127Q8.656 16.91 8.656 16.6Q8.656 16.29 8.873 16.073Z",
  create: "M11.458 21.5Q9.471 21.5 8.55 21.402Q7.629 21.304 7.023 20.998Q6.356 20.652 5.849 20.143Q5.342 19.635 5.012 18.967Q4.706 18.346 4.603 17.425Q4.5 16.504 4.5 14.533V9.477Q4.5 7.481 4.598 6.56Q4.696 5.638 5.012 5.033Q5.358 4.356 5.857 3.844Q6.356 3.333 7.023 3.012Q7.644 2.696 8.565 2.598Q9.487 2.5 11.458 2.5H13Q13.319 2.5 13.535 2.715Q13.75 2.931 13.75 3.25Q13.75 3.569 13.535 3.785Q13.319 4 13 4H11.458Q9.842 4 9.042 4.035Q8.242 4.069 7.702 4.344Q7.258 4.563 6.918 4.913Q6.579 5.263 6.344 5.717Q6.069 6.267 6.035 7.06Q6 7.852 6 9.477V14.533Q6 16.148 6.035 16.948Q6.069 17.748 6.344 18.298Q6.569 18.742 6.916 19.082Q7.263 19.421 7.717 19.665Q8.258 19.94 9.05 19.97Q9.842 20 11.458 20H12.619Q14.225 20 15.025 19.97Q15.825 19.94 16.365 19.665Q16.819 19.446 17.159 19.091Q17.498 18.737 17.733 18.283Q18.008 17.733 18.038 16.94Q18.067 16.148 18.067 14.533Q18.067 14.213 18.283 13.998Q18.498 13.783 18.817 13.783Q19.137 13.783 19.352 13.998Q19.567 14.213 19.567 14.533Q19.567 16.519 19.469 17.44Q19.371 18.362 19.065 18.967Q18.719 19.644 18.215 20.156Q17.712 20.667 17.044 20.998Q16.423 21.304 15.507 21.402Q14.59 21.5 12.619 21.5ZM10.121 14.692Q9.802 14.692 9.587 14.469Q9.371 14.246 9.371 13.927Q9.396 12.358 9.779 11.209Q10.162 10.06 11.271 8.95L16.913 3.288Q17.3 2.902 17.792 2.701Q18.285 2.5 18.817 2.5Q19.933 2.5 20.721 3.288Q21.51 4.077 21.51 5.192Q21.51 5.725 21.309 6.217Q21.108 6.71 20.721 7.106L15.079 12.767Q13.944 13.912 12.817 14.294Q11.69 14.677 10.121 14.692ZM10.902 13.162Q11.775 13.09 12.514 12.777Q13.254 12.463 14.01 11.698L19.667 6.037Q19.831 5.873 19.915 5.652Q20 5.431 20 5.202Q20 4.7 19.66 4.35Q19.319 4 18.817 4Q18.588 4 18.375 4.089Q18.162 4.179 17.983 4.358L12.34 10.019Q11.61 10.75 11.296 11.512Q10.983 12.273 10.902 13.162Z",
  folder: "M4.25 19.5Q3.521 19.5 3.011 18.989Q2.5 18.479 2.5 17.75V6.308Q2.5 5.579 3.039 5.039Q3.579 4.5 4.308 4.5H9.05Q9.412 4.5 9.745 4.64Q10.079 4.781 10.325 5.027L11.798 6.5H20.663Q20.983 6.5 21.198 6.715Q21.413 6.931 21.413 7.25Q21.413 7.569 21.198 7.785Q20.983 8 20.663 8H11.185L9.185 6H4.308Q4.173 6 4.087 6.087Q4 6.173 4 6.308V18Q4 17.865 4.053 17.899Q4.106 17.933 4.192 17.981L6.138 11.483Q6.319 10.9 6.804 10.546Q7.288 10.192 7.881 10.192H20.742Q21.662 10.192 22.201 10.923Q22.74 11.654 22.485 12.517L20.762 18.258Q20.59 18.821 20.12 19.161Q19.65 19.5 19.077 19.5ZM5.763 18H19.038Q19.144 18 19.226 17.942Q19.308 17.885 19.337 17.779L21.04 12.087Q21.088 11.933 20.992 11.812Q20.896 11.692 20.742 11.692H7.881Q7.775 11.692 7.693 11.75Q7.612 11.808 7.583 11.913ZM5.763 18 7.583 11.913Q7.602 11.865 7.612 11.822Q7.621 11.779 7.631 11.75Q7.64 11.721 7.65 11.692Q7.631 11.75 7.612 11.817Q7.602 11.865 7.578 11.937Q7.554 12.01 7.535 12.087L5.831 17.779Q5.812 17.827 5.802 17.87Q5.792 17.913 5.783 17.942Q5.773 17.971 5.763 18Z",
  refresh: "M12 20.657Q10.199 20.657 8.626 19.974Q7.052 19.292 5.883 18.124Q4.714 16.955 4.032 15.381Q3.35 13.808 3.35 12.007Q3.35 10.227 4.032 8.652Q4.714 7.077 5.883 5.899Q7.052 4.721 8.625 4.048Q10.199 3.375 12 3.375Q13.534 3.375 14.95 3.897Q16.367 4.419 17.534 5.418V4.468Q17.534 4.118 17.771 3.881Q18.008 3.643 18.359 3.643Q18.71 3.643 18.947 3.881Q19.184 4.118 19.184 4.468V7.297Q19.184 7.698 18.915 7.965Q18.647 8.233 18.251 8.233H15.419Q15.069 8.233 14.831 7.995Q14.594 7.758 14.594 7.407Q14.594 7.057 14.831 6.82Q15.069 6.583 15.419 6.583H16.341Q15.426 5.83 14.317 5.427Q13.208 5.025 12 5.025Q9.093 5.025 7.047 7.064Q5 9.103 5 12.005Q5 14.932 7.038 16.969Q9.075 19.007 12 19.007Q14.925 19.007 16.962 16.969Q19 14.932 19 12.007Q19 11.656 19.237 11.419Q19.474 11.182 19.825 11.182Q20.176 11.182 20.413 11.419Q20.65 11.656 20.65 12.007Q20.65 13.808 19.968 15.381Q19.286 16.955 18.117 18.124Q16.948 19.292 15.375 19.974Q13.802 20.657 12 20.657Z"
};

const libraryElement = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};

function libraryButton(text, action, quiet = false) {
  const button = libraryElement("button", `bettergravity-pet-library__button${quiet ? " is-quiet" : ""}`, text);
  button.type = "button";
  button.addEventListener("click", () => { void action(); });
  return button;
}

function libraryIcon(name) {
  const icon = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  icon.setAttribute("viewBox", name === "pet" ? "0 -960 960 960" : "0 0 24 24");
  icon.setAttribute("fill", "currentColor");
  icon.setAttribute("aria-hidden", "true");
  const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
  path.setAttribute("d", name === "pet" ? PAW : PET_LIBRARY_ICONS[name]);
  icon.append(path);
  return icon;
}

// Display details belong to the chosen pet's stable id, including the bundled
// companion. Keep them in durable plugin storage alongside its selection.
function petDetails(pet) {
  const saved = plugin.storage.get(`petDetails:${pet.id}`);
  if (!saved || typeof saved !== "object") return pet;
  return { ...pet,
    displayName: typeof saved.displayName === "string" && saved.displayName.trim() ? saved.displayName.trim().slice(0, 100) : pet.displayName,
    description: typeof saved.description === "string" ? saved.description.slice(0, 500) : pet.description
  };
}

function openPetEditor(pet) {
  if (!libraryPage || libraryBusy || libraryDisposed) return;
  petEditor?.close(false);
  const page = libraryPage;
  const wasInert = page.inert === true;
  // Own the host: Gemini App removes its chat-dialog hosts when it reloads.
  const host = libraryElement("div", "bettergravity-pet-editor");
  const backdrop = libraryElement("div", "willow-gdlg-backdrop");
  backdrop.setAttribute("aria-hidden", "true");
  const surface = libraryElement("form", "willow-gdlg-surface");
  surface.setAttribute("role", "dialog");
  surface.setAttribute("aria-modal", "true");
  surface.setAttribute("aria-labelledby", "bettergravity-pet-editor-title");
  surface.noValidate = true;
  const title = libraryElement("h2", "willow-gdlg-title", "Đổi tên thú cưng");
  title.id = "bettergravity-pet-editor-title";
  const content = libraryElement("div", "willow-gdlg-content");
  const field = (tag, label, value, limit) => {
    const wrapper = libraryElement("label", "bettergravity-pet-editor__label", label);
    const outlineField = libraryElement("div", "willow-gdlg-field");
    const input = libraryElement(tag, "willow-gdlg-field__input");
    input.setAttribute("aria-label", label);
    input.value = value;
    input.maxLength = limit;
    if (tag === "textarea") {
      outlineField.classList.add("bettergravity-pet-editor__description");
      input.rows = 3;
    } else input.autocomplete = "off";
    const outline = libraryElement("div", "willow-gdlg-field__outline");
    outline.setAttribute("aria-hidden", "true");
    outlineField.append(input, outline);
    wrapper.append(outlineField);
    content.append(wrapper);
    return input;
  };
  const name = field("input", "Tên thú cưng", pet.displayName, 100);
  const description = field("textarea", "Mô tả", pet.description ?? "", 500);
  const error = libraryElement("p", "bettergravity-pet-editor__error");
  error.id = "bettergravity-pet-editor-error";
  error.setAttribute("role", "alert");
  error.hidden = true;
  content.append(error);
  const actions = libraryElement("div", "willow-gdlg-actions");
  const cancel = libraryElement("button", "willow-gdlg-pill");
  cancel.type = "button";
  cancel.append(libraryElement("span", "willow-gdlg-pill__label", "Hủy"));
  const save = libraryElement("button", "willow-gdlg-pill");
  save.type = "submit";
  save.disabled = true;
  save.append(libraryElement("span", "willow-gdlg-pill__label", "Lưu tên"));
  actions.append(cancel, save);
  surface.append(title, content, actions);
  host.append(backdrop, surface);
  document.body.append(host);
  page.inert = true;
  let closing = false;
  let closeTimer;
  const focusRow = () => [...(libraryRoot?.querySelectorAll("[data-pet-choice]") ?? [])].find(row => row.dataset.petChoice === pet.id)?.focus({ preventScroll: true });
  const finish = restoreFocus => {
    clearTimeout(closeTimer);
    cancelAnimationFrame(openFrame);
    document.removeEventListener("focusin", keepFocus, true);
    host.remove();
    page.inert = wasInert;
    if (petEditor?.host === host) petEditor = null;
    if (restoreFocus && page === libraryPage && !libraryDisposed) focusRow();
  };
  const close = (restoreFocus = true) => {
    if (!restoreFocus) { finish(false); return; }
    if (closing) return;
    closing = true;
    backdrop.classList.remove("willow-gdlg-backdrop--shown");
    closeTimer = setTimeout(() => finish(true), previewMotion?.matches ? 0 : 75);
  };
  const keepFocus = event => {
    if (!host.contains(event.target) && host.isConnected) name.focus({ preventScroll: true });
  };
  const update = () => {
    error.hidden = true;
    const trimmed = name.value.trim();
    save.disabled = !trimmed || trimmed.length > 100 || description.value.length > 500 ||
      (trimmed === pet.displayName && description.value === (pet.description ?? ""));
  };
  const commit = () => {
    if (closing || save.disabled || libraryDisposed || libraryPage !== page) return;
    try {
      plugin.storage.set(`petDetails:${pet.id}`, { displayName: name.value.trim(), description: description.value });
      if (greeting && sheetId() === pet.id) {
        greeting.title = `Xin chào, mình là ${petName()}`;
        signature = "";
        poll();
      }
      renderPetLibrary();
      close();
    } catch (failure) {
      error.textContent = failure?.message ?? "Không thể lưu thay đổi. Vui lòng thử lại.";
      error.hidden = false;
    }
  };
  name.addEventListener("input", update);
  description.addEventListener("input", update);
  surface.addEventListener("submit", event => { event.preventDefault(); event.stopPropagation(); commit(); });
  cancel.addEventListener("click", () => close());
  backdrop.addEventListener("click", () => close());
  host.addEventListener("keydown", event => {
    event.stopPropagation();
    if (event.isComposing) return;
    if (event.key === "Escape") { event.preventDefault(); close(); }
    else if (event.key === "Enter" && (event.target === name || (event.target === description && (event.ctrlKey || event.metaKey)))) {
      event.preventDefault(); commit();
    } else if (event.key === "Tab") {
      const controls = [name, description, cancel, save].filter(control => !control.disabled);
      const next = controls.indexOf(document.activeElement) + (event.shiftKey ? -1 : 1);
      if (next < 0 || next >= controls.length) {
        event.preventDefault(); controls[(next + controls.length) % controls.length].focus();
      }
    }
  });
  document.addEventListener("focusin", keepFocus, true);
  const openFrame = requestAnimationFrame(() => {
    if (closing || !host.isConnected) return;
    backdrop.classList.add("willow-gdlg-backdrop--shown");
    surface.classList.add("willow-gdlg-surface--shown");
  });
  petEditor = { host, close };
  name.focus({ preventScroll: true });
  name.select();
}

function paintPetPreview() {
  clearTimeout(previewTimer);
  const preview = libraryRoot?.querySelector(".bettergravity-pet-library__sprite");
  if (!preview || libraryDisposed) return;
  const state = PET_PREVIEW_STATES[previewState];
  const name = petName();
  preview.dataset.petPreviewState = state.id;
  preview.setAttribute("aria-label", `${name}: ${state.label}`);
  libraryRoot.querySelector(".bettergravity-pet-library__state-name").textContent = state.label;
  for (const dot of libraryRoot.querySelectorAll("[data-pet-animation]")) {
    const current = dot.dataset.petAnimation === state.id;
    dot.setAttribute("aria-pressed", String(current));
    dot.tabIndex = current ? 0 : -1;
  }
  let frame = 0;
  const count = state.durations?.length ?? state.count;
  const paint = () => {
    if (!preview.isConnected || libraryDisposed) return;
    preview.style.backgroundPosition = `${frame / 7 * 100}% ${state.row * 10}%`;
    if (previewMotion?.matches) return;
    const delay = state.durations?.[frame] ?? (frame === count - 1 ? state.last : state.duration);
    frame = (frame + 1) % count;
    previewTimer = setTimeout(paint, delay);
  };
  paint();
}

function selectPreviewState(index) {
  previewState = (index + PET_PREVIEW_STATES.length) % PET_PREVIEW_STATES.length;
  paintPetPreview();
}

function renderPetPreview() {
  const hero = libraryElement("section", "bettergravity-pet-library__hero");
  hero.setAttribute("aria-label", "Hoạt ảnh thú cưng");
  hero.setAttribute("aria-roledescription", "carousel");
  const stage = libraryElement("div", "bettergravity-pet-library__stage");
  const arrow = (name, step, label) => {
    const button = libraryButton("", () => selectPreviewState(previewState + step));
    button.classList.add("bettergravity-pet-library__arrow");
    button.setAttribute("aria-label", label);
    button.setAttribute("aria-controls", "bettergravity-pet-preview");
    button.dataset.petLibraryFocus = name;
    button.append(libraryIcon(name));
    return button;
  };
  const preview = libraryElement("div", "bettergravity-pet-library__sprite");
  preview.id = "bettergravity-pet-preview";
  preview.setAttribute("role", "img");
  const sheet = selectedPet?.spritesheetDataUrl || settings.sheet;
  if (sheet) preview.style.backgroundImage = `url(${JSON.stringify(sheet)})`;
  stage.append(arrow("previous", -1, "Hoạt ảnh trước"), preview, arrow("next", 1, "Hoạt ảnh tiếp"));
  const label = libraryElement("p", "bettergravity-pet-library__state-name");
  label.setAttribute("aria-live", "polite");
  label.setAttribute("aria-atomic", "true");
  const dots = libraryElement("div", "bettergravity-pet-library__pagination");
  dots.setAttribute("role", "group");
  dots.setAttribute("aria-label", "Chọn hoạt ảnh");
  PET_PREVIEW_STATES.forEach((state, index) => {
    const dot = libraryButton("", () => selectPreviewState(index));
    dot.classList.add("bettergravity-pet-library__dot");
    dot.dataset.petAnimation = state.id;
    dot.dataset.petLibraryFocus = `animation:${state.id}`;
    dot.setAttribute("aria-label", state.label);
    dot.setAttribute("aria-controls", preview.id);
    dot.title = state.label;
    dot.append(libraryElement("span", ""));
    dots.append(dot);
  });
  hero.append(stage, label, dots);
  hero.addEventListener("keydown", event => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.isComposing) return;
    const next = event.key === "ArrowLeft" ? previewState - 1 : event.key === "ArrowRight" ? previewState + 1 :
      event.key === "Home" ? 0 : event.key === "End" ? PET_PREVIEW_STATES.length - 1 : null;
    if (next === null) return;
    event.preventDefault();
    selectPreviewState(next);
    if (event.target.closest("[data-pet-animation]")) dots.querySelector('[aria-pressed="true"]').focus();
  });
  return hero;
}

async function refreshPetLibrary() {
  if (libraryDisposed) return;
  if (libraryBusy || libraryRefreshing) { libraryRefreshPending = true; return; }
  libraryRefreshing = true;
  const mine = ++libraryRequest;
  try {
    try {
      if (!plugin.pets) throw new Error("Restart Antigravity to activate pet creation.");
      const next = await plugin.pets.read();
      if (libraryDisposed || mine !== libraryRequest) return;
      libraryState = next;
      libraryError = next.message ?? "";
      const customId = selectedPetId.startsWith("custom:") ? selectedPetId.slice(7) : null;
      if (customId && next.pets.some(pet => pet.id === customId)) {
        const loaded = await plugin.pets.load(customId);
        if (libraryDisposed || mine !== libraryRequest) return;
        const changed = selectedPet?.spritesheetDataUrl !== loaded.spritesheetDataUrl;
        selectedPet = loaded;
        if (changed) begin();
      }
    } catch (error) {
      if (libraryDisposed || mine !== libraryRequest) return;
      libraryError = error?.message ?? String(error);
    }
    renderPetLibrary();
  } finally {
    libraryRefreshing = false;
    // A burst of folder/settings notifications needs one follow-up read of the
    // latest state, not concurrent copies of every sprite and preview.
    if (libraryRefreshPending && !libraryBusy && !libraryDisposed) {
      libraryRefreshPending = false;
      void refreshPetLibrary();
    }
  }
}

async function selectLibraryPet(id) {
  const mine = ++libraryRequest;
  libraryBusy = true;
  renderPetLibrary();
  try {
    if (id !== "rocky" && !id.startsWith("custom:")) throw new Error("Unknown pet selection.");
    const next = id === "rocky" ? null : await plugin.pets.load(id.slice(7));
    if (libraryDisposed || mine !== libraryRequest) return;
    selectedPet = next;
    selectedPetId = id;
    plugin.storage.set("selectedPet", id);
    settings.sheet = "";
    libraryError = "";
    begin();
  } catch (error) {
    if (!libraryDisposed) libraryError = error?.message ?? String(error);
  } finally {
    libraryBusy = false;
    renderPetLibrary();
    if (libraryRefreshPending) { libraryRefreshPending = false; void refreshPetLibrary(); }
  }
}

async function createPet() {
  if (libraryBusy || libraryDisposed) return;
  const creationPage = libraryPage;
  let restorePageOnError = false;
  libraryBusy = true;
  libraryCreating = true;
  libraryError = "";
  renderPetLibrary();
  try {
    if (!plugin.pets) throw new Error("Restart Antigravity to activate pet creation.");
    await plugin.pets.prepareCreation();
    if (libraryDisposed || (creationPage && libraryPage !== creationPage)) return;
    if (!(await newConversation(true))) throw new Error("The new conversation could not be opened.");
    libraryHref = location.href;
    const expected = currentId();
    const current = () => !libraryDisposed && (!creationPage || libraryPage === creationPage) && currentId() === expected && projectlessHome();
    const field = await waitForComposer(current);
    if (!field || !current()) throw new Error("The new conversation is no longer selected.");
    const draft = "value" in field ? field.value : field.textContent;
    if (draft?.trim()) throw new Error("The new conversation already has a draft. Clear it before creating a pet.");
    const prompt = "Use the hatch-pet skill to create a pet based on what you know about me. Show me the character and animation previews.";
    // The contenteditable composer cannot accept insertText while its page is
    // inert. Restore the conversation before focusing and filling its editor.
    closePetLibrary();
    restorePageOnError = creationPage !== null;
    if (!typeInto(field, prompt)) throw new Error("The pet request could not be added to the composer.");
    // Codex's Create action prefills a projectless chat; the user can add a
    // description or reference image before sending the request.
    window.BetterGravity?.panel?.close();
    field.focus();
  } catch (error) {
    if (!libraryDisposed) {
      libraryError = error?.message ?? String(error);
      if (restorePageOnError) openPetLibrary(false);
    }
  } finally {
    libraryBusy = false;
    libraryCreating = false;
    renderPetLibrary();
    if (libraryRefreshPending) { libraryRefreshPending = false; void refreshPetLibrary(); }
  }
}

function renderPetLibrary() {
  if (!libraryRoot || libraryDisposed) return;
  // Deduplicate rocky-companion so Rocky only appears once cleanly.
  const customPets = (libraryState?.pets ?? []).filter((pet) => pet.id !== "rocky-companion" && pet.id !== "rocky");
  const records = [
    { id: "rocky", displayName: "Rocky", description: "Thú cưng Pixel Art đồng hành mặc định tích hợp sẵn trong AMD+." },
    ...customPets.map(pet => ({ ...pet, id: `custom:${pet.id}` }))
  ].map(petDetails);
  if (selectedPetId === "custom:rocky-companion") {
    selectedPetId = "rocky";
    plugin.storage.set("selectedPet", "rocky");
  }
  const runs = (libraryState?.runs ?? []).filter(run => run.stage !== "ready");
  const notice = libraryError || (libraryState === null ? "Đang tải danh sách thú cưng…" : "");
  const snapshot = [libraryBusy, libraryCreating, shown, selectedPetId, settings.sheet,
    selectedPet?.spritesheetDataUrl, petName(), notice, !!libraryError, libraryState === null, records.length, runs.length];
  for (const pet of records) snapshot.push(pet.id, pet.displayName, pet.description, pet.previewDataUrl);
  for (const run of runs) snapshot.push(run.name, run.stage, run.message, run.previewDataUrl);
  if (libraryRenderSnapshot?.length === snapshot.length && snapshot.every((value, index) => value === libraryRenderSnapshot[index])) return;
  clearTimeout(previewTimer);
  const scrollTop = libraryPage?.scrollTop ?? 0;
  const focusKey = libraryRoot.contains(document.activeElement) ? document.activeElement?.dataset.petLibraryFocus : null;
  libraryRoot.replaceChildren();
  const header = libraryElement("header", "bettergravity-pet-library__header");
  const title = libraryElement("h1", "", "Thú cưng đồng hành");
  title.id = "bettergravity-pets-title";
  title.tabIndex = -1;
  header.append(title, libraryElement("p", "", "Chọn thú cưng đồng hành cho không gian làm việc hoặc tạo mới bằng AI."));
  libraryRoot.append(header);
  const actions = libraryElement("div", "bettergravity-pet-library__actions");
  actions.setAttribute("aria-label", "Quản lý thú cưng");
  const create = libraryButton(libraryCreating ? "Đang mở…" : "Tạo mới bằng Gemini", createPet);
  create.classList.add("is-primary");
  create.dataset.petLibraryFocus = "create";
  create.prepend(libraryIcon("create"));
  create.disabled = libraryBusy;
  const visibility = libraryButton("", () => setShown(!shown));
  visibility.append(libraryIcon("pet"), libraryElement("span", "", shown ? "Ẩn thú cưng" : "Hiện thú cưng"));
  visibility.dataset.petLibraryFocus = "visibility";
  visibility.setAttribute("aria-pressed", String(shown));
  const refresh = libraryButton("", refreshPetLibrary);
  refresh.classList.add("is-icon-only");
  refresh.dataset.petLibraryFocus = "refresh";
  refresh.setAttribute("aria-label", "Làm mới danh sách");
  refresh.title = "Làm mới danh sách";
  refresh.append(libraryIcon("refresh"));
  refresh.disabled = libraryBusy;
  actions.append(create, visibility, refresh);
  libraryRoot.append(actions, renderPetPreview());
  if (notice) {
    const message = libraryElement("p", "bettergravity-pet-library__notice", notice);
    message.setAttribute("role", libraryError ? "alert" : "status");
    libraryRoot.append(message);
  }
  const stages = ["preparing", "imagining", "posing", "hatching"];
  const labels = ["Đang chuẩn bị", "Phác thảo tạo hình", "Tạo chuỗi chuyển động", "Hoàn thiện thú cưng"];
  const progressCards = [];
  for (const run of runs) {
    const card = libraryElement("section", "bettergravity-pet-library__progress");
    if (run.previewDataUrl) {
      const image = libraryElement("img", "bettergravity-pet-library__progress-image");
      image.src = run.previewDataUrl;
      image.alt = `${run.name} đang được tạo`;
      card.append(image);
    }
    const content = libraryElement("div", "bettergravity-pet-library__progress-content");
    content.append(libraryElement("strong", "", run.name));
    const steps = libraryElement("ol", "bettergravity-pet-library__steps");
    steps.setAttribute("aria-label", `Đang tạo ${run.name}`);
    labels.forEach((label, index) => {
      const step = libraryElement("li", "", label);
      step.dataset.stage = index < stages.indexOf(run.stage) ? "complete" : stages[index] === run.stage ? "current" : "pending";
      if (step.dataset.stage === "current") step.setAttribute("aria-current", "step");
      steps.append(step);
    });
    content.append(steps);
    if (run.stage === "error") content.append(libraryElement("p", "bettergravity-pet-library__notice", run.message || "Quá trình tạo gặp sự cố."));
    card.append(content);
    progressCards.push(card);
  }
  const available = libraryElement("section", "bettergravity-pet-library__available");
  const list = libraryElement("div", "bettergravity-pet-library__list");
  const heading = libraryElement("h2", "", `Danh sách thú cưng (${records.length})`);
  heading.id = "bettergravity-pets-available";
  available.setAttribute("aria-labelledby", heading.id);
  list.setAttribute("role", "list");
  for (const pet of records) {
    const row = libraryElement("div", "bettergravity-pet-library__row");
    row.dataset.petChoice = pet.id;
    row.dataset.petLibraryFocus = `edit:${pet.id}`;
    row.tabIndex = 0;
    row.setAttribute("role", "listitem");
    row.setAttribute("aria-label", pet.displayName);
    row.setAttribute("aria-description", "Nhấn đúp hoặc Enter để đổi tên và mô tả.");
    row.setAttribute("aria-keyshortcuts", "Enter F2");
    row.title = "Nhấn đúp để chỉnh tên và mô tả";
    row.addEventListener("dblclick", event => {
      if (event.target.closest("button")) return;
      event.preventDefault(); event.stopPropagation(); openPetEditor(pet);
    });
    row.addEventListener("keydown", event => {
      if (event.target !== row || event.isComposing || !["Enter", "F2"].includes(event.key)) return;
      event.preventDefault(); event.stopPropagation(); openPetEditor(pet);
    });
    const thumbnail = libraryElement("div", "bettergravity-pet-library__thumbnail");
    if (pet.previewDataUrl) {
      const image = libraryElement("img", "");
      image.src = pet.previewDataUrl;
      image.alt = "";
      thumbnail.append(image);
    } else thumbnail.dataset.builtin = "true";
    const details = libraryElement("div", "bettergravity-pet-library__details");
    details.append(libraryElement("strong", "", pet.displayName), libraryElement("span", "", pet.description ?? "Thú cưng tùy chỉnh của bạn."));
    const current = selectedPetId === pet.id && !settings.sheet;
    const choose = libraryButton(current ? "Đang chọn" : "Chọn thú cưng", () => selectLibraryPet(pet.id), true);
    choose.dataset.petLibraryFocus = `use:${pet.id}`;
    choose.setAttribute("aria-label", `${current ? "Đang chọn:" : "Chọn thú cưng:"} ${pet.displayName}`);
    choose.classList.toggle("is-selected", current);
    choose.disabled = current || libraryBusy;
    row.append(thumbnail, details, choose);
    list.append(row);
  }
  available.append(heading, list);
  libraryRoot.append(available);
  if (customPets.length === 0) available.append(libraryElement("p", "bettergravity-pet-library__empty", "Nhấn \"Tạo mới bằng Gemini\" rồi mô tả thú cưng bạn thích — thú cưng tạo xong sẽ tự xuất hiện tại đây."));
  libraryRoot.append(...progressCards);
  paintPetPreview();
  if (libraryPage) libraryPage.scrollTop = scrollTop;
  if (focusKey) [...libraryRoot.querySelectorAll("[data-pet-library-focus]")].find(node => node.dataset.petLibraryFocus === focusKey)?.focus({ preventScroll: true });
  libraryRenderSnapshot = snapshot;
}

function petLibraryViewport() {
  const conversation = document.querySelector(VIEW);
  if (conversation) return conversation.parentElement === document.body ? conversation : conversation.parentElement;
  const main = document.querySelector(".flex-1.flex.flex-col.min-w-0.h-full");
  return main?.querySelector(".flex-1.min-h-0") ?? main?.children[1] ?? document.querySelector("main, [role='main']");
}

function hidePetLibrarySiblings() {
  if (!libraryViewport) return;
  for (const child of libraryViewport.children) {
    if (child === libraryPage || libraryHiddenChildren.has(child)) continue;
    libraryHiddenChildren.set(child, { inert: child.inert === true, ariaHidden: child.getAttribute("aria-hidden") });
    child.setAttribute("data-pet-page-hidden", "");
    child.inert = true;
    child.setAttribute("aria-hidden", "true");
  }
}

function closePetLibrary() {
  petEditor?.close(false);
  clearTimeout(previewTimer);
  libraryViewportObserver?.disconnect();
  libraryViewportObserver = null;
  libraryPage?.remove();
  libraryPage = null;
  libraryRoot = null;
  libraryRenderSnapshot = null;
  for (const [child, previous] of libraryHiddenChildren) {
    child.removeAttribute("data-pet-page-hidden");
    child.inert = previous.inert;
    if (child.getAttribute("aria-hidden") === "true") {
      if (previous.ariaHidden === null) child.removeAttribute("aria-hidden");
      else child.setAttribute("aria-hidden", previous.ariaHidden);
    }
  }
  libraryHiddenChildren.clear();
  libraryViewport?.removeAttribute("data-pet-page-host");
  libraryViewport?.removeAttribute("data-pet-page-positioned");
  libraryViewport = null;
  document.body.classList.remove("bettergravity-pets-open");
  libraryButtonHandle?.setActive(false);
}

function openPetLibrary(refresh = true) {
  if (libraryDisposed) return;
  if (libraryPage?.isConnected) return;
  const skills = document.getElementById("gemini-skills-view");
  if (skills && skills.style.display !== "none") document.getElementById("gemini-skills-button")?.click();
  for (const customView of document.querySelectorAll('[id$="-view"], [id$="-page"]')) {
    if (customView !== libraryPage && customView.id !== "bettergravity-pets-view" && customView.id !== "gemini-skills-view" && customView.isConnected && customView.style.display !== "none") {
      const btnId = customView.id.replace(/-view$|-page$/, "-button");
      const btn = document.getElementById(btnId);
      if (btn) btn.click();
      else customView.style.display = "none";
    }
  }
  const viewport = petLibraryViewport();
  if (!viewport || viewport === document.body) return;
  closePetLibrary();
  window.BetterGravity?.panel?.close();
  libraryHref = location.href;
  libraryViewport = viewport;
  libraryViewport.setAttribute("data-pet-page-host", "");
  if (getComputedStyle(viewport).position === "static") libraryViewport.setAttribute("data-pet-page-positioned", "");
  libraryPage = libraryElement("section", "bettergravity-pets-page");
  libraryPage.id = "bettergravity-pets-view";
  libraryPage.setAttribute("role", "region");
  libraryPage.setAttribute("aria-labelledby", "bettergravity-pets-title");
  libraryRoot = libraryElement("div", "bettergravity-pet-library");
  libraryPage.append(libraryRoot);
  libraryViewport.append(libraryPage);
  // Keep the host's flex layout intact while making the covered content inert.
  hidePetLibrarySiblings();
  libraryViewportObserver = new MutationObserver(hidePetLibrarySiblings);
  libraryViewportObserver.observe(libraryViewport, { childList: true });
  document.body.classList.add("bettergravity-pets-open");
  libraryButtonHandle?.setActive(true);
  renderPetLibrary();
  libraryRoot.querySelector("h1").focus({ preventScroll: true });
  if (refresh) void refreshPetLibrary();
}

plugin.onDispose(() => {
  libraryDisposed = true;
  libraryRequest++;
  closePetLibrary();
});

const leavePetLibrary = event => {
  if (!libraryPage || event.betterGravityKeepPetLibrary) return;
  const target = event.target;
  if (!(target instanceof Element) || target.closest("#bettergravity-pets-view, [data-bettergravity-button='Pets']")) return;
  if (target.closest(`${NEW_CHAT}, [data-testid='history-button'], #gemini-skills-button, #gemini-scheduled-tasks-button, [data-testid='automations-button'], #gemini-new-project-button, ${ROW}, #gemini-experience-switch, a[href*='/c/'], [role='navigation'] a, [role='navigation'] button:not([data-bettergravity-button='Pets']), [data-testid*='button']`)) closePetLibrary();
};
const leavePetLibraryFromKeyboard = event => {
  if ((event.ctrlKey || event.metaKey) && event.shiftKey && event.key.toLowerCase() === "o" && !event.isComposing) closePetLibrary();
};
document.addEventListener("click", leavePetLibrary, true);
window.addEventListener("keydown", leavePetLibraryFromKeyboard, true);
window.addEventListener("popstate", closePetLibrary);
window.addEventListener("hashchange", closePetLibrary);
previewMotion?.addEventListener?.("change", paintPetPreview);
plugin.onDispose(() => {
  document.removeEventListener("click", leavePetLibrary, true);
  window.removeEventListener("keydown", leavePetLibraryFromKeyboard, true);
  window.removeEventListener("popstate", closePetLibrary);
  window.removeEventListener("hashchange", closePetLibrary);
  previewMotion?.removeEventListener?.("change", paintPetPreview);
});

/* ── Reading the sidebar ───────────────────────────────────────────────────
 *
 * One row is one thread, and its mark is its level, in the order Antigravity's
 * own component tries them. This is Vr(): waiting outranks failed outranks
 * running outranks review outranks idle, and idle is not news.
 *
 * `failed` is the exception, because no Antigravity row can say it. Its
 * conversation status has no failure in it; a failure is a property of the
 * latest *step*, drawn as a red status dot in the thread itself — wh() in its
 * bundle is `latestStep.status is CANCELED, ERROR or INTERRUPTED, or the step is
 * an errorMessage`. So the thread on screen is asked directly, and "latest" is
 * taken literally: the red dot only counts while it is the last thing in the
 * transcript, so sending again or getting a reply clears it the way a new turn
 * clears it in Codex.
 */

function textOf(element) {
  if (!element) return "";
  // The host embeds Markdown CSS inside replies. Reading textContent directly
  // puts the stylesheet's opening comment in the pet card before the message.
  // Skip non-content subtrees without changing the transcript or forcing layout.
  const ignored = 'style, script, template, noscript, [hidden], [aria-hidden="true"]';
  if (element.closest(ignored)) return "";
  const walker = element.ownerDocument.createTreeWalker(element, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      if (node.nodeType === Node.TEXT_NODE) return NodeFilter.FILTER_ACCEPT;
      return node.matches(ignored) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_SKIP;
    }
  });
  const text = [];
  for (let node = walker.nextNode(); node; node = walker.nextNode()) text.push(node.textContent);
  return text.join("").replace(/\s+/g, " ").trim();
}

/**
 * Which of the row's marks is showing, as one of Codex's five levels.
 *
 * XW() in Antigravity's bundle builds a row's status from four flags, and every
 * one of them turns out to be one of Codex's levels wearing another name:
 *
 *   isPendingUserInteraction  the agent has asked something      → waiting
 *   isBackgroundWorking       run status IDLE, trajectory not    → running
 *                             (bM(): `notFullyIdle`)
 *   isLoading                 the same trajectory flag, or a     → running
 *                             running agent state
 *   isUnread                  last activity is newer than the    → review
 *                             last time you looked at the thread
 *
 * They are tried in that order by ZU(), which is Vr()'s order too, so this is a
 * transcription rather than a decision. Only `isUnread` needs anything said about
 * it, and that is said at LIVE.
 */
function statusOfRow(row) {
  if (row.querySelector(ROW_ATTENTION) !== null) return "waiting";
  if (row.querySelector(ROW_WORKING) !== null) return "running";
  if (row.querySelector(ROW_SPINNER) !== null) return "running";
  if (row.querySelector(ROW_UNREAD) !== null) return "review";
  return "idle";
}

/**
 * Which thread is on screen, or "" when the transcript is not naming one.
 *
 * Antigravity puts the same data-cascade-id on the transcript container as on the
 * row, with the literal "conversation" standing in for none. Reading it here means
 * the reading lands on the right thread whether or not the sidebar has a row for
 * it or agrees about what is selected — this build renders no row at all for the
 * thread in front of you, and marks none of them selected.
 */
function currentId() {
  if (libraryPage?.isConnected) return "";
  const raw = document.querySelector(VIEW)?.getAttribute(ROW_ID) ?? "";
  if (raw && raw !== "conversation") return raw;
  const match = typeof window !== "undefined" && window.location?.pathname ? window.location.pathname.match(/\/c\/([a-zA-Z0-9_-]+)/) : null;
  return match ? match[1] : "";
}

/**
 * The thread on screen: which one it is, and the level only it can report.
 *
 * Two levels, because no row can say either: a run in flight while the composer
 * has nothing queued, and a failure as the last thing that happened.
 */
function currentStatus() {
  if (libraryPage?.isConnected) return { id: "", status: "" };
  const view = document.querySelector(VIEW);
  const id = currentId();

  if (view !== null) {
    const marks = view.querySelectorAll(`${VIEW_ERROR}, ${VIEW_REPLY}, ${VIEW_SENT}`);
    const last = marks[marks.length - 1];
    if (last !== undefined && last.matches(VIEW_ERROR)) return { id, status: "failed" };
  }
  return { id, status: document.querySelector(STOPPING) !== null ? "running" : "" };
}

/**
 * The name of the thread on screen, or "" when it has not got one.
 *
 * nYb() in Antigravity's bundle is one line — `document.title = title(activeId) ||
 * product.nameShort` — so the window title is the active conversation's name, and
 * the product name is what stands in for a thread with no name yet.
 *
 * That is true of a window showing a conversation. It is not true of every window:
 * with no conversation open the workbench falls back to its own title template and
 * puts the workspace there instead, which is how a card once ended up named
 * `C:\Users\…\Chats` — a folder, read as a thread. So the row for the thread on
 * screen is asked first, and the window title is only believed when it does not
 * look like a path.
 */
function currentTitle() {
  const id = currentId();
  if (id !== "") {
    const row = document.querySelector(`${ROW}[${ROW_ID}="${CSS.escape(id)}"]`);
    const named = row === null ? "" : titleOfRow(row);
    if (named !== "") return named;
    const store = findHostStore();
    const summary = store?.getState()?.trajectorySummaries?.summaries?.[id];
    const sTitle = summary?.summary || summary?.title;
    if (typeof sTitle === "string" && sTitle.trim() && sTitle.trim() !== "<original_task>") {
      return sTitle.trim();
    }
  }

  const title = document.title.trim();
  if (title === "" || title === HOST_NAME) return "";
  return /[\\/]|^[A-Za-z]:$/.test(title) ? "" : title;
}

/**
 * The reasoning summary Antigravity is showing, as the card's second line.
 *
 * Ir() in avatar-overlay-native-frame does the same with Codex's own reasoning
 * summary, which is why the card has room for two lines at all.
 */
function summaryText() {
  const all = document.querySelectorAll(SUMMARY);
  return textOf(all[all.length - 1]).slice(0, 160);
}

function findFiber(node) {
  if (typeof plugin.react?.getFiber === "function") {
    const f = plugin.react.getFiber(node);
    if (f) return f;
  }
  if (!node) return null;
  for (const key of Object.getOwnPropertyNames(node)) {
    if (key.startsWith("__reactFiber$") || key.startsWith("__reactInternalInstance$")) {
      return node[key];
    }
  }
  return null;
}

function formatActivityDetail(raw, toolName) {
  const tn = String(toolName || "").toLowerCase();
  if (tn === "view_file" || tn === "list_dir" || tn === "find_by_name") return "Đang phân tích tệp";
  if (tn === "replace_file_content" || tn === "write_to_file") return "Đang chỉnh sửa mã";
  if (tn === "read_url_content" || tn === "search_web" || tn.includes("devtools") || tn.includes("computer-use") || tn.includes("browser")) return "Đang dùng trình duyệt";
  if (tn === "grep_search") return "Đang tìm mã nguồn";
  if (tn === "generate_image") return "Đang tạo hình ảnh";
  if (tn === "invoke_subagent" || tn === "manage_subagents" || tn === "define_subagent") return "Đang chạy tác nhân phụ";
  if (tn === "ask_question") return "Chờ bạn phản hồi";
  if (tn === "run_command") {
    if (typeof raw === "string" && raw.trim()) {
      const s = raw.trim();
      if (/\b(tests?|vitest|jest|pytest)\b/i.test(s)) return "Đang chạy kiểm thử";
      if (/\b(build|bundle|compile)\b/i.test(s)) return "Đang biên dịch dự án";
    }
    return "Đang chạy lệnh";
  }

  if (typeof raw !== "string") return "";
  const s = raw.trim();
  if (!s) return "";

  if (s === "Đang chạy kiểm thử" || s === "Đang chạy lệnh" || s === "Đang chạy tác nhân phụ" ||
      s === "Đang dùng trình duyệt" || s === "Đang chỉnh sửa mã" || s === "Đang phân tích tệp" ||
      s === "Đang tìm mã nguồn" || s === "Đang tạo hình ảnh" || s === "Đang biên dịch dự án") {
    return s;
  }

  if (/subagent/i.test(s)) return "Đang chạy tác nhân phụ";

  // 1. Commands & tests first so commands with file paths aren't confused with file viewing
  if (/^Run\b|^Running\b|^Ran\b|^Execut|^Task:\b|^Checked\b/i.test(s) || /command\s+execution/i.test(s) || /^(node|pnpm|npm|git|bash|powershell)\b/i.test(s)) {
    const clean = s.replace(/^Task:\s*/i, "").replace(/\s+/g, " ");
    if (/\b(tests?|vitest|jest|pytest)\b/i.test(clean)) return "Đang chạy kiểm thử";
    if (/\b(build|bundle|compile)\b/i.test(clean)) return "Đang biên dịch dự án";
    return "Đang chạy lệnh";
  }

  // 2. Browser & Web interactions
  if (
    /\b(browser|chrome|devtools|url|http|navigate|page|screenshot|snapshot|appshot|click|dom|read_url)\b/i.test(s) ||
    /^(using\s+browser|browsing|navigating|navigated|web\s+search|reading\s+url|clicked|clicking)/i.test(s)
  ) {
    return "Using browser";
  }

  // 3. File editing & writing
  if (
    /\b(edit|editing|edited|write|writing|written|replace|replacing|patch|patching|modify|modifying|save|saving|delete|deleting|create|creating)\b/i.test(s) &&
    /\b(file|files|code|content|line|document|script|\.[a-z0-9]{1,4})\b/i.test(s)
  ) {
    return "Editing files";
  }
  if (/^(editing|edited|writing|modifying|patching|file\s+edit|created?\s+(new\s+)?file)\b/i.test(s)) {
    return "Editing files";
  }

  // 4. File analysis & reading
  if (
    /\b(read|reading|view|viewing|analyz|analyzing|inspect|inspecting|explor|exploring|list|listing|scan|scanning)\b/i.test(s) &&
    /\b(file|files|directory|folder|code|repo|codebase|workspace|\.[a-z0-9]{1,4})\b/i.test(s)
  ) {
    return "Analyzing files";
  }
  if (/^(explored|exploring|analyzing|reading|viewing|inspecting|scanning|directory\s+analysis|file\s+view)\b/i.test(s)) {
    return "Analyzing files";
  }

  // 5. Codebase / text search
  if (/\b(search|searching|searched|grep|ripgrep|find_by_name|grep_search)\b/i.test(s)) {
    if (/\b(web|google|internet|url)\b/i.test(s)) return "Using browser";
    return "Searching codebase";
  }

  const clean = s.replace(/\s+/g, " ");
  if (/\b(test|vitest|jest|pytest)\b/i.test(clean)) return "Running tests";
  if (/\b(build|building|compile|compiling|bundle|bundling)\b/i.test(clean)) return "Building project";
  if (/\bimage\b/i.test(s) && /\b(generate|generating|create|creating)\b/i.test(s)) return "Generating image";

  if (/^needs\s+approval|^waiting\s+on|^waiting\s+for/i.test(s)) return s.slice(0, 160);
  if (/^thinking\b|^thought\b/i.test(s)) return "Thinking";

  return s.length > 50 ? s.slice(0, 50).trim() + "…" : s;
}

function isElementVisible(el) {
  if (!el) return false;
  if (typeof el.checkVisibility === "function") {
    return el.checkVisibility({ opacityProperty: true, visibilityProperty: true });
  }
  if (el.classList.contains("agent-cursor-hidden") || el.classList.contains("hidden")) {
    return false;
  }
  if (el.hidden || el.style?.display === "none" || el.style?.visibility === "hidden" || el.style?.opacity === "0") {
    return false;
  }
  if (el.offsetParent === null && el.isConnected && typeof window !== "undefined" && window.navigator && !/jsdom/i.test(window.navigator.userAgent)) {
    if (el.style?.position !== "fixed" && !el.closest?.('[style*="position: fixed"], [style*="position:fixed"]')) {
      return false;
    }
  }
  return true;
}

function hasActiveSpinner(el) {
  if (!el) return false;
  if (el.classList.contains("animate-spin") && isElementVisible(el)) return true;
  const spinners = el.querySelectorAll('.animate-spin, [data-testid="status-loading-spinner"], [data-testid="loading-indicator"]');
  for (const s of spinners) {
    if (isElementVisible(s)) {
      let hiddenParent = false;
      let cur = s.parentElement;
      while (cur && cur !== el) {
        if (cur.hidden || cur.style?.display === "none" || cur.classList.contains("hidden") || cur.classList.contains("agent-cursor-hidden")) {
          hiddenParent = true;
          break;
        }
        cur = cur.parentElement;
      }
      if (!hiddenParent) return true;
    }
  }
  return false;
}

function isBrowserActive() {
  const cursor = document.querySelector('[data-testid="browser-agent-cursor"]');
  if (cursor && isElementVisible(cursor) && !cursor.classList.contains("agent-cursor-hidden")) {
    return true;
  }
  const viewport = document.querySelector('[data-testid*="browser-viewport"], [data-testid*="computer-use-overlay"]');
  if (viewport && isElementVisible(viewport)) {
    return true;
  }
  return false;
}

function isStepActive(el, text) {
  if (!el || !text) return false;
  const trimmed = text.trim();
  if (/^(Ran|Explored|Searched|Edited|Written|Created|Canceled|Thought)\b/i.test(trimmed)) {
    return false;
  }
  if (hasActiveSpinner(el)) {
    return true;
  }
  if (/^(Running|Exploring|Searching|Editing|Writing|Creating|Thinking|Using)\b/i.test(trimmed)) {
    return true;
  }
  return false;
}

function getOnScreenActivityDetail() {
  // 1. Browser or computer-use agent cursor active
  if (isBrowserActive()) {
    return "Using browser";
  }

  // 2. Running items panel (subagents, tasks, running commands)
  const panel = document.querySelector('[data-testid="running-items-panel"]');
  if (panel) {
    let fiber = findFiber(panel);
    while (fiber) {
      const p = fiber.memoizedProps;
      if (p?.subagents && Array.isArray(p.subagents) && p.subagents.length > 0) {
        const activeSub = p.subagents.find((s) => !s.completedAtMs && !s.killed && !s.terminatedEarly && (s.step?.status === 2 || s.status === 2 || s.isRunning === true) && s.step?.status !== 3 && s.step?.status !== 6 && s.step?.status !== 7);
        if (activeSub) {
          const subDesc = activeSub.taskSnapshot?.description || activeSub.taskSnapshot?.toolSummary || activeSub.liveToolSummary || activeSub.toolSummary || activeSub.subagentName;
          const formatted = formatActivityDetail(subDesc, activeSub.taskSnapshot?.toolName || activeSub.toolName);
          if (formatted && formatted !== "Thinking") return formatted;
          return "Running subagent";
        }
      }
      if (p?.tasks && Array.isArray(p.tasks) && p.tasks.length > 0) {
        const activeTask = p.tasks.find((t) => !t.completedAtMs && !t.killed && !t.terminatedEarly && (t.step?.status === 2 || t.status === 2 || t.isRunning === true) && t.step?.status !== 3 && t.step?.status !== 6 && t.step?.status !== 7);
        if (activeTask) {
          const desc = activeTask.taskSnapshot?.description || activeTask.taskSnapshot?.toolSummary || activeTask.taskSnapshot?.taskName || activeTask.liveToolSummary || activeTask.toolSummary || activeTask.taskName || activeTask.description;
          const formatted = formatActivityDetail(desc, activeTask.taskSnapshot?.toolName || activeTask.toolName);
          if (formatted) return formatted;
          return "Running command";
        }
      }
      fiber = fiber.return;
    }

    const panelItem = panel.querySelector(".max-h-32");
    if (panelItem && hasActiveSpinner(panelItem)) {
      const label = panelItem.querySelector("span.text-sm");
      const itemText = textOf(label || panelItem);
      if (itemText) {
        const formatted = formatActivityDetail(itemText);
        if (formatted) return formatted;
      }
    }
    const panelBtn = panel.querySelector("button");
    if (panelBtn && hasActiveSpinner(panelBtn)) {
      const btnLabel = panelBtn.querySelector("span.text-sm");
      const btnText = textOf(btnLabel || panelBtn);
      if (btnText) {
        const formatted = formatActivityDetail(btnText);
        if (formatted) return formatted;
      }
    }
  }

  // 3. Active steps in conversation view - search from bottom (latest) up
  const convo = document.querySelector(VIEW);
  if (convo) {
    const isTurnRunning = document.querySelector(STOPPING) !== null;

    const sel = '[data-testid="thinking-collapsible-trigger"], [data-testid="run-command-step"], [data-testid="tool-group-collapsible"], [data-testid*="tool-step"], [data-testid*="tool-call"]';
    const candidates = convo.querySelectorAll(sel);
    for (let i = candidates.length - 1; i >= 0; i--) {
      const el = candidates[i];
      const tid = el.getAttribute("data-testid") || "";
      const text = textOf(el);
      if (!text) continue;

      if (!isStepActive(el, text)) continue;

      if (tid === "thinking-collapsible-trigger") {
        return "Thinking";
      }
      const formatted = formatActivityDetail(text);
      if (formatted) return formatted;
    }

    // Streaming planner response text or thinking fallback when turn is running
    if (isTurnRunning) {
      const thinkingTrigger = convo.querySelector('[data-testid="thinking-collapsible-trigger"]');
      if (thinkingTrigger && (hasActiveSpinner(thinkingTrigger) || /^thinking\b/i.test(textOf(thinkingTrigger)))) {
        return "Thinking";
      }

      const summaries = convo.querySelectorAll(SUMMARY);
      if (summaries.length > 0) {
        const text = textOf(summaries[summaries.length - 1]).slice(0, 160);
        if (text) return text;
      }

      return "Thinking";
    }
  }

  // 4. Fallback to AgentStatesManager for active conversation
  const currentId = document.querySelector(VIEW)?.getAttribute("data-cascade-id") ||
                    document.querySelector('[data-testid="agent-input-box"]')?.getAttribute("data-cascade-id");
  if (currentId) {
    const manager = findAgentStatesManager();
    if (manager) {
      const st = getProviderState(manager, currentId);
      const act = extractActivityFromState(st);
      if (act) return act;
    }
  }

  return "";
}

function readDetail(read) {
  if (read.status !== "running" && read.status !== "waiting") {
    return "";
  }
  if (read.onScreen) {
    const live = getOnScreenActivityDetail();
    if (live) return live;
  }
  if (typeof read.detail === "string" && read.detail.trim()) {
    const formatted = formatActivityDetail(read.detail);
    if (formatted) return formatted;
    return read.detail.trim();
  }
  if (!read.onScreen && read.status === "running") {
    const manager = findAgentStatesManager();
    if (manager && read.key) {
      const st = getProviderState(manager, read.key);
      const act = extractActivityFromState(st);
      if (act) return act;
    }
  }
  if (read.onScreen && read.status === "running") {
    return summaryText();
  }
  // A virtualized/unmounted chat still has its last known progress. Losing its
  // DOM must not erase a long subtitle and shrink every other card in the tray.
  const previous = seen.get(read.key);
  if (previous?.status === read.status) return previous.subtitle ?? "";
  return "";
}

/** The row each entry was read from, so a click on its card can open it. */
const found = new Map();

/**
 * A row's title: its overlay anchor's label, or the visible span if it has none.
 *
 * The anchor is preferred because its label is the thread's title and nothing else,
 * where `span.truncate` is shared with the sidebar's headings and its workspace
 * line — so the first span inside a row shaped unexpectedly can be a folder name.
 */
function titleOfRow(row) {
  const label = row.querySelector(ROW_LINK)?.getAttribute("aria-label") ?? "";
  const named = label.replace(/\s+/g, " ").trim();
  return named !== "" ? named : textOf(row.querySelector(ROW_TITLE));
}

/**
 * What each thread was last seen doing.
 *
 * Activity recency is separate from the notification's `updatedAtMs`, which
 * controls expiry and dismissal. Streaming progress can reorder a card without
 * resurrecting a dismissed notification. `live` is the answer to the
 * question below. It is not pruned against what the sidebar is showing, because
 * the sidebar is virtualised — a thread that scrolls out of the list has not gone
 * quiet, and coming back as an unseen row would cost it everything the pet knows
 * about it. So it is bounded instead.
 */
const seen = new Map();

/** As many threads as a long sidebar could plausibly hold, and no more. */
const SEEN_MAX = 512;

/**
 * Whether a thread has done anything while the pet has been watching.
 *
 * This is the one place the port has to translate rather than copy. Codex fills
 * its tray from live conversation state: a thread it has actually got loaded,
 * with a runtime status and an unread flag that only exists because a turn
 * finished under its nose. Antigravity's sidebar is not that — it is history, a
 * fortnight of it, and its unread dot is stored against `localLastViewedTimes`,
 * so a reply you never went back to read still has its dot a week later.
 *
 * Copying the read literally is what put three permanent cards under the pet:
 * three old threads with old unread dots, forever. So a thread earns its place
 * two ways. Either it is doing something now — working, needs input, blocked,
 * the levels that cannot be stale — or the pet watched its level change, which
 * is the nearest thing a DOM read has to "this happened while I was here". A dot
 * that was already lit when the pet arrived is the baseline and says nothing.
 *
 * That is Codex's own distinction, and it is why its tray holds the threads that
 * were open while it was running and nothing else.
 */
const LIVE = new Set(["running", "waiting", "failed"]);

function findHostStore() {
  for (const selector of [ROW_LIST, VIEW, COMPOSER, ROW, "#root", "body"]) {
    const anchor = document.querySelector(selector);
    if (anchor === null) continue;
    let fiber = findFiber(anchor);
    for (let depth = 0; fiber && depth < 36; depth += 1, fiber = fiber.return) {
      const contexts = [fiber.memoizedProps?.value];
      let dependency = fiber.dependencies?.firstContext;
      for (let index = 0; dependency && index < 32; index += 1, dependency = dependency.next) {
        contexts.push(dependency.memoizedValue);
      }
      for (const context of contexts) {
        const store = context?.store;
        if (typeof store?.getState === "function") return store;
      }
    }
  }
  return null;
}

function findRouter() {
  for (const selector of [VIEW, ROW_LIST, "#root", "body"]) {
    const anchor = document.querySelector(selector);
    if (!anchor) continue;
    let fiber = findFiber(anchor);
    for (let depth = 0; fiber && depth < 40; depth += 1, fiber = fiber.return) {
      if (typeof fiber.memoizedProps?.router?.navigate === "function") {
        return fiber.memoizedProps.router;
      }
      let dep = fiber.dependencies?.firstContext;
      for (let i = 0; dep && i < 30; i += 1, dep = dep.next) {
        if (typeof dep.memoizedValue?.navigate === "function" && dep.memoizedValue.parseLocation) {
          return dep.memoizedValue;
        }
      }
    }
  }
  return null;
}

function findAgentStatesManager() {
  for (const selector of [
    '[data-testid="agent-input-box"]',
    '[data-testid="running-items-panel"]',
    '[data-testid="conversation-view"]',
    ROW_LIST,
    "#root",
    "body"
  ]) {
    const anchor = document.querySelector(selector);
    if (!anchor) continue;
    let fiber = findFiber(anchor);
    for (let depth = 0; fiber && depth < 36; depth += 1, fiber = fiber.return) {
      if (typeof fiber.memoizedProps?.value?.getAgentStates === "function") return fiber.memoizedProps.value;
      let dep = fiber.dependencies?.firstContext;
      for (let i = 0; dep && i < 32; i += 1, dep = dep.next) {
        if (typeof dep.memoizedValue?.getAgentStates === "function") {
          return dep.memoizedValue;
        }
      }
    }
  }
  return null;
}

function getProviderState(manager, cascadeId) {
  if (!manager) return null;
  let provider = null;
  if (typeof manager.peek === "function") {
    try {
      provider = manager.peek(cascadeId);
    } catch {}
  }
  if (!provider && typeof manager.getAgentStates === "function") {
    try {
      const map = manager.getAgentStates();
      provider = map?.get?.(cascadeId)?.provider;
    } catch {}
  }
  return provider?.getState?.() || null;
}

function extractActivityFromState(st) {
  if (!st || typeof st !== "object") return null;

  // 1. Background tasks
  if (Array.isArray(st.backgroundTasks) && st.backgroundTasks.length > 0) {
    for (const t of st.backgroundTasks) {
      const status = t.step?.status ?? (t.status ?? 2);
      const isRunning = (status === 2 || status === 9 || t.isRunning === true) &&
        status !== 3 && status !== 6 && status !== 7 &&
        !t.completedAtMs && !t.killed && !t.terminatedEarly;
      if (isRunning) {
        const desc = t.taskSnapshot?.description || t.taskSnapshot?.toolSummary || t.taskSnapshot?.taskName ||
                     t.liveToolSummary || t.toolSummary || t.taskName || t.description;
        const toolName = t.taskSnapshot?.toolName || t.toolName;
        const formatted = formatActivityDetail(desc, toolName);
        return formatted || "Running command";
      }
    }
  }

  // 2. Background commands
  if (Array.isArray(st.backgroundCommands) && st.backgroundCommands.length > 0) {
    const activeCmd = st.backgroundCommands.find((c) => !c.completed && !c.killed);
    if (activeCmd) {
      const formatted = formatActivityDetail(activeCmd.command || activeCmd.description);
      return formatted || "Running command";
    }
  }

  // 3. Subagent states
  if (st.subagentStates && typeof st.subagentStates === "object") {
    const activeSubs = Object.values(st.subagentStates).filter((s) => s && !s.killed && !s.fullyIdle);
    if (activeSubs.length > 0) {
      const sub = activeSubs[0];
      const subDesc = sub.latestStep?.metadata?.toolSummary || sub.latestStep?.metadata?.toolAction || sub.subagentName;
      const formatted = formatActivityDetail(subDesc, sub.latestStep?.metadata?.toolName);
      return (formatted && formatted !== "Thinking") ? formatted : "Running subagent";
    }
  }

  // 4. TrajectorySlice steps
  if (Array.isArray(st.trajectorySlice?.stepsInSlice)) {
    const steps = st.trajectorySlice.stepsInSlice;
    for (let i = steps.length - 1; i >= Math.max(0, steps.length - 5); i--) {
      const step = steps[i];
      if (step.status === 2 || step.status === 8 || step.status === 9) {
        const desc = step.step?.value?.args?.toolAction ||
                     step.step?.value?.args?.toolSummary ||
                     step.metadata?.toolAction ||
                     step.metadata?.toolSummary ||
                     step.step?.value?.result?.stepRenderInfo?.title;
        const toolName = step.metadata?.toolCall?.name || step.metadata?.toolName;
        if (desc || toolName) {
          const formatted = formatActivityDetail(desc, toolName);
          if (formatted && formatted !== "Thinking") {
            return formatted;
          }
        }
      }
    }
    const last = steps.at(-1);
    const latest = last?.step?.value;
    const active = st.fullyIdle !== true && (st.status === 2 || st.fullyIdle === false || [2, 8, 9].includes(last?.status));
    if (active && typeof latest?.response === "string" && latest.response.trim()) {
      return latest.response.replace(/\s+/g, " ").trim().slice(0, 160);
    }
    if (active && (latest?.thinking || latest?.rawThinking)) return "Thinking";
  }

  return null;
}

/** Include step identity: two successive commands can have the same label. */
function activityRevision(state) {
  if (!state) return undefined;
  const steps = state.trajectorySlice?.stepsInSlice;
  return JSON.stringify([
    state.status, state.executableStatus, state.executorLoopStatus, state.fullyIdle,
    state.trajectorySlice?.totalStepsLength,
    Array.isArray(steps) ? steps.slice(-2).map(step => [
      step.type, step.status, step.metadata?.executionId,
      toTimestampMs(step.metadata?.createdAt), toTimestampMs(step.metadata?.startedAt),
      toTimestampMs(step.metadata?.completedAt), step.metadata?.toolSummary, step.metadata?.toolAction,
      step.step?.value?.response?.length, step.step?.value?.thinking?.length,
      step.step?.value?.rawThinking?.length
    ]) : null
  ]);
}

function toTimestampMs(timeObj) {
  if (!timeObj) return 0;
  if (typeof timeObj === "number") return timeObj;
  const sec = Number(timeObj.seconds || 0);
  const nanos = Number(timeObj.nanos || 0);
  return sec * 1000 + Math.round(nanos / 1e6);
}

/**
 * Read current work from Antigravity's live Redux store, including conversations
 * whose rows are virtualised, filtered, or collapsed. React context dependencies
 * expose the same store used by the sidebar's selectors. getState() is deliberate:
 * a fiber's memoized summary can belong to the previous render.
 *
 * Only a bounded ancestor walk is needed. Older hosts without these context
 * fields keep the DOM sensor; no last-known running flag is retained indefinitely.
 */
function backgroundWorking() {
  const store = findHostStore();
  if (!store) return false;
  try {
    const summaries = store.getState()?.trajectorySummaries?.summaries;
    if (summaries === null || typeof summaries !== "object" || Array.isArray(summaries)) return false;
    return Object.values(summaries).some((summary) => {
      if (summary === null || typeof summary !== "object") return false;
      // CascadeRunStatus: RUNNING=2, CANCELING=3, BUSY=4. notFullyIdle also
      // covers background agents; waitingSteps are a pause for user input.
      const active = summary.notFullyIdle === true || summary.hasActiveChildren === true ||
        summary.status === 2 || summary.status === 3 || summary.status === 4;
      return active && !(Array.isArray(summary.waitingSteps) && summary.waitingSteps.length > 0);
    });
  } catch {
    // Host internals can change independently of this plugin; the DOM still works.
  }
  return false;
}

/**
 * The stamp each dismissed card had, per key.
 *
 * The tray is read off the DOM every two seconds, so without this the next poll
 * would put a dismissed card straight back. Codex dismisses one notification by
 * id and a later event makes a new notification with a new id, so a dismissal
 * only ever covers the thing that was on screen — which here is the stamp, since
 * a stamp only moves when the level changes. Send a working thread's card away
 * and it stays away; when it finishes, that is news again.
 */
const dismissed = new Map();

/** Older than the longest window below, so no dismissal outlives its card. */
const DISMISSED_MS = 10080 * 60 * 1000;

function isSubagentTrajectory(id, s) {
  if (!s || typeof s !== "object") return false;
  if (s.summary === "<original_task>") return true;
  if (s.trajectoryMetadata?.subagentSpec) return true;
  const rootId = s.trajectoryMetadata?.rootConversationId;
  if (typeof rootId === "string" && rootId.length > 0 && rootId !== id) return true;
  const parentId = s.trajectoryMetadata?.parentConversationId;
  if (typeof parentId === "string" && parentId.length > 0 && parentId !== id) return true;
  return false;
}

function getSubagentRootId(id, s) {
  if (!s || typeof s !== "object") return null;
  const rootId = s.trajectoryMetadata?.rootConversationId;
  if (typeof rootId === "string" && rootId.length > 0 && rootId !== id) return rootId;
  const parentId = s.trajectoryMetadata?.parentConversationId;
  if (typeof parentId === "string" && parentId.length > 0 && parentId !== id) return parentId;
  return null;
}

/**
 * Every row, as an id and a level, with the thread on screen consulted.
 *
 * `place` is the row's position in the sidebar, which is worth carrying: the list
 * is ordered by recency, newest at the top — 27m, 1h, 3h, 1d, 2w — so where two
 * threads cannot be told apart by their own timestamps, the sidebar has already
 * said which of them is newer.
 */
function readRows() {
  const current = currentStatus();
  const rows = [];
  const seenKeys = new Set();
  const subagentActivityByRoot = new Map();
  const waitingDetailsByRoot = new Map();
  const runningDetailsByRoot = new Map();
  const revisions = new Map();

  const manager = findAgentStatesManager();
  if (manager && typeof manager.getAgentStates === "function") {
    try {
      const statesMap = manager.getAgentStates();
      if (statesMap && typeof statesMap.entries === "function") {
        for (const [cascadeId, item] of statesMap.entries()) {
          const st = item?.provider?.getState?.();
          if (!st) continue;
          revisions.set(cascadeId, activityRevision(st));
          const act = extractActivityFromState(st);
          if (act) {
            runningDetailsByRoot.set(cascadeId, act);
            if (act === "Running subagent") {
              subagentActivityByRoot.set(cascadeId, true);
            }
          }
        }
      }
    } catch {
      // Defensive
    }
  }

  const runningPanel = document.querySelector('[data-testid="running-items-panel"]');
  if (runningPanel) {
    let fiber = findFiber(runningPanel);
    while (fiber) {
      const p = fiber.memoizedProps;
      const cascadeId = p?.cascadeId;
      if (cascadeId && typeof cascadeId === "string") {
        if (p?.subagents && Array.isArray(p.subagents)) {
          const activeSub = p.subagents.find((s) => !s.completedAtMs && !s.killed && !s.terminatedEarly && (s.step?.status === 2 || s.status === 2 || s.isRunning === true) && s.step?.status !== 3 && s.step?.status !== 6 && s.step?.status !== 7);
          if (activeSub) {
            const subDesc = activeSub.taskSnapshot?.description || activeSub.taskSnapshot?.toolSummary || activeSub.liveToolSummary || activeSub.toolSummary || activeSub.subagentName;
            const formatted = formatActivityDetail(subDesc, activeSub.taskSnapshot?.toolName || activeSub.toolName);
            runningDetailsByRoot.set(cascadeId, (formatted && formatted !== "Thinking") ? formatted : "Running subagent");
          }
        }
        if (p?.tasks && Array.isArray(p.tasks)) {
          const activeTask = p.tasks.find((t) => !t.completedAtMs && !t.killed && !t.terminatedEarly && (t.step?.status === 2 || t.status === 2 || t.isRunning === true) && t.step?.status !== 3 && t.step?.status !== 6 && t.step?.status !== 7);
          if (activeTask) {
            const desc = activeTask.taskSnapshot?.description || activeTask.taskSnapshot?.toolSummary || activeTask.taskSnapshot?.taskName || activeTask.liveToolSummary || activeTask.toolSummary || activeTask.taskName || activeTask.description;
            const formatted = formatActivityDetail(desc, activeTask.taskSnapshot?.toolName || activeTask.toolName);
            runningDetailsByRoot.set(cascadeId, formatted || "Running command");
          }
        }
      }
      fiber = fiber.return;
    }
  }

  const store = findHostStore();
  let summaries = null;
  let localViewTimes = {};
  if (store) {
    try {
      const state = store.getState();
      summaries = state?.trajectorySummaries?.summaries;
      localViewTimes = state?.conversation?.localLastViewedTimes || {};

      if (summaries && typeof summaries === "object" && !Array.isArray(summaries)) {
        for (const [id, s] of Object.entries(summaries)) {
          if (!s || typeof s !== "object") continue;

          // Check if trajectory is an active subagent/child task of another conversation
          const isSubagent = isSubagentTrajectory(id, s);
          const rootId = getSubagentRootId(id, s);
          const isRunning = (s.status === 2 || s.notFullyIdle === true) && !(Array.isArray(s.waitingSteps) && s.waitingSteps.length > 0);

          if (isSubagent && rootId && isRunning) {
            const hasSubSpec = !!(s.trajectoryMetadata?.subagentSpec || s.summary === "<original_task>");
            if (hasSubSpec) {
              subagentActivityByRoot.set(rootId, true);
              if (!runningDetailsByRoot.has(rootId)) {
                runningDetailsByRoot.set(rootId, "Running subagent");
              }
            } else {
              const formatted = formatActivityDetail(s.summary || s.title);
              if (!runningDetailsByRoot.has(rootId)) {
                runningDetailsByRoot.set(rootId, formatted || "Running command");
              }
            }
          }

          if (Array.isArray(s.waitingSteps) && s.waitingSteps.length > 0) {
            const wait = s.waitingSteps[0];
            const waitDesc = wait?.actionDescription || wait?.requestedInteraction?.interaction?.value?.actionDescription;
            if (waitDesc) waitingDetailsByRoot.set(id, "Needs approval: " + waitDesc);
            else if (wait?.toolName) waitingDetailsByRoot.set(id, "Waiting on " + wait.toolName);
          }
        }
      }
    } catch {
      // Store reading is defensive
    }
  }

  let index = 0;
  for (const row of document.querySelectorAll(ROW)) {
    index += 1;

    const id = row.getAttribute(ROW_ID) ?? "";
    const onScreen =
      current.id !== "" ? id === current.id : row.getAttribute("data-selected") === "true";
    let status = statusOfRow(row);
    let detail = "";

    if (subagentActivityByRoot.has(id)) {
      status = "running";
      detail = runningDetailsByRoot.get(id) || "Running subagent";
    } else if (runningDetailsByRoot.has(id)) {
      status = "running";
      detail = runningDetailsByRoot.get(id);
    } else if (waitingDetailsByRoot.has(id)) {
      detail = waitingDetailsByRoot.get(id);
    }

    if (status === "running" && !detail && manager) {
      const st = getProviderState(manager, id);
      const act = extractActivityFromState(st);
      if (act) detail = act;
    }

    // The thread on screen only ever speaks for itself, and only when what it has
    // to say outranks what its own row said.
    if (onScreen && current.status !== "" && PRIORITY[current.status] < PRIORITY[status]) {
      status = current.status;
    }

    const key = id.length > 0 ? id : `row:${index}`;
    seenKeys.add(key);

    rows.push({
      row,
      onScreen,
      status,
      detail,
      place: index,
      key,
      title: titleOfRow(row) || `Thread ${index}`,
      age: ageFromStamp(textOf(row.querySelector(ROW_STAMP))),
      sortAtMs: Math.max(toTimestampMs(summaries?.[id]?.lastModifiedTime), toTimestampMs(summaries?.[id]?.lastUserInputTime)),
      activityRevision: revisions.get(id),
      turnStartedAtMs: toTimestampMs(summaries?.[id]?.lastUserInputTime)
    });
  }

  // Read any conversations from the store that are not in the DOM
  // (e.g. they belong to the other experience tab like Chat vs Work, or sidebar is collapsed/virtualized)
  if (summaries && typeof summaries === "object" && !Array.isArray(summaries)) {
    const now = Date.now();
    let storePlace = index + 100;

    for (const [id, s] of Object.entries(summaries)) {
      if (!s || typeof s !== "object" || seenKeys.has(id)) continue;

      // Skip subagents so they never appear as independent cards
      if (isSubagentTrajectory(id, s)) continue;

      const title = s.summary || s.title;
      if (typeof title !== "string" || !title.trim() || title.trim() === "<original_task>") continue;

      seenKeys.add(id);
      storePlace += 1;

      const onScreen = current.id !== "" && id === current.id;
      let status = "idle";
      let detail = "";

      const hasWaiting = Array.isArray(s.waitingSteps) && s.waitingSteps.length > 0;
      const hasActiveSub = subagentActivityByRoot.has(id);
      const isRunning = (s.status === 2 || s.notFullyIdle === true || s.hasActiveChildren === true || hasActiveSub) && !hasWaiting;

      if (hasWaiting) {
        status = "waiting";
        detail = waitingDetailsByRoot.get(id) || "Needs input";
      } else if (hasActiveSub) {
        status = "running";
        detail = runningDetailsByRoot.get(id) || "Running subagent";
      } else if (isRunning) {
        status = "running";
        detail = runningDetailsByRoot.get(id) || "";
        if (!detail && manager) {
          const st = getProviderState(manager, id);
          const act = extractActivityFromState(st);
          if (act) detail = act;
        }
      } else if (onScreen && current.status !== "" && PRIORITY[current.status] < PRIORITY[status]) {
        status = current.status;
      } else {
        const modTime = toTimestampMs(s.lastModifiedTime);
        const viewTime = Math.max(
          toTimestampMs(s.annotations?.lastUserViewTime),
          toTimestampMs(localViewTimes[id])
        );
        if (modTime > viewTime && modTime > 0 && !onScreen) {
          status = "review";
        }
      }

      const modTime = toTimestampMs(s.lastModifiedTime);
      const inputTime = toTimestampMs(s.lastUserInputTime);
      const age = modTime > 0 ? Math.max(0, now - modTime) : null;
      const sortAtMs = Math.max(inputTime, modTime);

      rows.push({
        row: null,
        onScreen,
        status,
        detail,
        place: storePlace,
        key: id,
        title: title.trim(),
        age,
        sortAtMs,
        activityRevision: revisions.get(id),
        turnStartedAtMs: inputTime
      });
    }
  }

  return { rows, current };
}

function readEntries() {
  const { rows, current } = readRows();
  const now = Date.now();
  const entries = [];
  found.clear();

  const remember = (read) => {
    const before = seen.get(read.key);
    const subtitle = readDetail(read);
    const revision = read.activityRevision ?? before?.activityRevision;
    const sourceAtMs = Math.max(read.sortAtMs || 0, before?.sourceAtMs || 0);
    const turnStartedAtMs = Math.max(read.turnStartedAtMs || 0, before?.turnStartedAtMs || 0);
    const statusChanged = before !== undefined && before.status !== read.status;
    const newTurn = before !== undefined && turnStartedAtMs > before.turnStartedAtMs;
    const activityChanged = before !== undefined && (
      statusChanged || before.title !== read.title || before.subtitle !== subtitle ||
      before.activityRevision !== revision || sourceAtMs > before.sourceAtMs
    );
    const live = LIVE.has(read.status) || activityChanged || (before?.live ?? false);
    const expiry = EXPIRY_MS[read.status];
    const dated = expiry !== undefined && read.age !== null ? now - read.age : now;
    const updatedAtMs = statusChanged || newTurn || before === undefined ? dated : before.updatedAtMs;
    const sortAtMs = activityChanged ? now : (before?.sortAtMs ?? datedAt(read, now));
    seen.set(read.key, {
      status: read.status, title: read.title, subtitle, activityRevision: revision,
      sourceAtMs, turnStartedAtMs, updatedAtMs, sortAtMs, live
    });

    // Existing unread history is the baseline; idle rows never become cards.
    if (read.status === "idle" || !live || (expiry !== undefined && now - updatedAtMs >= expiry)) return;

    found.set(read.key, read.row);
    entries.push({
      key: read.key,
      status: read.status,
      title: read.title,
      subtitle,
      place: read.place,
      sortAtMs,
      updatedAtMs
    });
  };

  for (const read of rows) remember(read);

  // The thread in front of you does not always have a row: the sidebar can be
  // collapsed, and when it is open it is virtualised, so a thread can be on screen
  // and scrolled out of its own list at the same time. It goes through the same
  // bookkeeping as a row, under the same id where there is one, so that its card
  // holds its place in the sort and keeps whatever the pet knows about the thread
  // for when a row for it does appear.
  const named = new Set(rows.map((entry) => entry.key));
  const key = current.id !== "" ? current.id : CURRENT_KEY;
  if (current.status !== "" && !named.has(key)) {
    remember({
      key,
      status: current.status,
      title: currentTitle() || "Hội thoại hiện tại",
      onScreen: true,
      row: null,
      age: null,
      place: 0,
      activityRevision: activityRevision(getProviderState(findAgentStatesManager(), key))
    });
  }

  // Nothing here is pruned against what the sidebar is showing — see `seen` —
  // so both maps are trimmed by age instead: the oldest threads first, and any
  // dismissal too old for its card to still exist.
  if (seen.size > SEEN_MAX) {
    const oldest = [...seen.entries()].sort((a, b) => a[1].updatedAtMs - b[1].updatedAtMs);
    for (const [key] of oldest.slice(0, seen.size - SEEN_MAX)) seen.delete(key);
  }
  for (const [key, at] of [...dismissed]) {
    if (now - at >= DISMISSED_MS) dismissed.delete(key);
  }

  return entries;
}

/* ── The greeting ──────────────────────────────────────────────────────────
 *
 * Ti() (native-page 1431), which is a notification and nothing more:
 *
 *   { action: null, body: "I'm here to help keep your ChatGPT sessions moving",
 *     controlTarget: null, expiresAtMs: n + Ii, id: "first-awake",
 *     isLoading: !1, kind: "first-awake", level: "info",
 *     localConversationId: null, notificationPreferenceId: null,
 *     source: "local", title: "Hi, I'm {petName}", turnKey: null,
 *     updatedAtMs: n, waitingRequest: null }
 *
 * ji('first-awake') is 4 — the lowest priority there is, level with idle — so one
 * thread doing anything at all sorts above the greeting and the pet gets on with
 * its job. Which is why this is a card rather than a wave of its own: the wave is
 * what rr() makes of the card being at the front of the list, so it lasts
 * precisely as long as nothing more important has arrived.
 */

const GREETING_KEY = "first-awake";

/** Ii: eight seconds. */
const GREETING_MS = 8 * 1000;

/** Codex's own body copy, for its own product. */
const GREETING_BODY = "Mình luôn đồng hành và theo dõi phiên Antigravity cùng bạn!";

/**
 * Which pet has already been greeted.
 *
 * `first-awake-pet-notification-avatar-ids`: ua() (native-page 3731) builds the
 * greeting only for an avatar whose id is not in that list, and Rn() (2314) puts
 * the id in it as the overlay mounts — so the greeting is once per pet for good,
 * not once per launch. The sheet stands in for the avatar id, which means a pet
 * you have just pointed at a new sheet introduces itself and the one you have had
 * for a month does not.
 */
const GREETED_KEY = "greeted";

/** Which sheet is being worn, as the thing that gets remembered. */
const sheetId = () => {
  if (selectedPet) return `custom:${selectedPet.id}`;
  const custom = typeof settings.sheet === "string" ? settings.sheet.trim() : "";
  return custom.length === 0 ? "rocky" : custom;
};

/**
 * The name it gives, out of the sheet it is wearing.
 *
 * Codex reads `displayName` off the avatar. The bundled sheet's is Rocky; a custom
 * one is named after its file, so pointing the setting at `luna.webp` is all it
 * takes to be introduced to Luna.
 */
function petName() {
  if (selectedPet) return petDetails({ ...selectedPet, id: `custom:${selectedPet.id}` }).displayName;
  const id = sheetId();
  if (id === "rocky") return petDetails({ id, displayName: "Rocky" }).displayName;

  const file = id.split(/[?#]/, 1)[0].replace(/\.[a-z0-9]+$/i, "");
  const words = file
    .slice(file.lastIndexOf("/") + 1)
    .split(/[^\p{L}\p{N}]+/u)
    .filter((word) => word.length > 0)
    .map((word) => word[0].toUpperCase() + word.slice(1));
  return words.length === 0 ? "Rocky" : words.join(" ").slice(0, 32);
}

/** The greeting while it is up, and null before it and after it. */
let greeting = null;

/** ua(): a greeting, or nothing at all. Called once, as the pet appears. */
function wake() {
  const id = sheetId();
  const stored = plugin.storage.get(GREETED_KEY, []);
  const ids = Array.isArray(stored) ? stored : [];
  if (ids.includes(id)) return;

  plugin.storage.set(GREETED_KEY, [...ids, id]);
  const now = Date.now();
  greeting = {
    key: GREETING_KEY,
    status: "greeting",
    title: `Hi, I'm ${petName()}`,
    subtitle: GREETING_BODY,
    place: Number.MAX_SAFE_INTEGER,
    sortAtMs: now,
    updatedAtMs: now,
    expiresAtMs: now + GREETING_MS
  };
}

/** Codex's latestActivityFirst normalizes session priority before comparing
 * recency. Status still controls each card's tone and the attention badge. */
function activityOf() {
  const all = readEntries();
  // Read work before hiding, dismissing, or bounding the notification list.
  // Sending a card away acknowledges that notification; it does not stop its agent.
  const working = all.some((entry) => entry.status === "running") || backgroundWorking();
  // Ci() dismisses one notification. A later status change gets a new stamp.
  const entries = all.filter((entry) => {
    const at = dismissed.get(entry.key);
    return at === undefined || entry.updatedAtMs > at;
  });
  const now = Date.now();

  // Ci() (native-page 1391) drops a notification whose expiry has passed, or that
  // has been dismissed. The greeting is the only card here with an expiry of its
  // own, and the only one whose dismissal is for good — there is no row for it to
  // come back on.
  if (greeting !== null && (now >= greeting.expiresAtMs || dismissed.has(GREETING_KEY))) {
    greeting = null;
  }
  if (greeting !== null) entries.push(greeting);

  entries.sort(
    (a, b) =>
      Number(a.status === "greeting") - Number(b.status === "greeting") ||
      b.sortAtMs - a.sortAtMs ||
      a.place - b.place ||
      a.key.localeCompare(b.key)
  );

  return { entries: settings.activity === false ? [] : entries.slice(0, MAX_ENTRIES), working };
}

/** Enough of the list to tell whether the pet needs to be told about it. */
/**
 * What was sent last, as one string, so an unchanged tray is not resent.
 *
 * Order-sensitive because the front card follows the most recent activity.
 * Work is included separately: a dismissed agent can finish while the tray stays
 * empty. Timestamps alone do not change anything the surface needs to draw.
 *
 * The title is in here, and it has to be: Antigravity names a conversation from
 * its first exchange, so a thread started at the pill arrives untitled and is
 * renamed a few seconds later. Without the title the card would keep the name it
 * was born with for as long as its level held.
 */
const signatureOf = (entries, working) =>
  JSON.stringify([working, entries.map((entry) => [entry.key, entry.status, entry.title, entry.subtitle])]);

/* ── The two places it can live ────────────────────────────────────────────
 *
 * Both of these call the same petSurface. The desktop one hands it across as
 * source, which plugin.overlay re-evaluates inside a transparent always-on-top
 * window; the window one calls it here and stands in for the channel with a set
 * of listeners. Neither knows anything the other does not.
 */

const PLUGIN_STYLE_ATTRIBUTE = "data-bettergravity-plugin-style";

/**
 * This plugin's own stylesheets, as text.
 *
 * The overlay window is `about:blank` on a different origin, so it can neither
 * resolve `styles/pet.css` nor fetch the sprite out of the plugin folder. It does
 * not have to: the loader folds every local `url()` in a plugin's CSS into a data
 * URI before injecting it, so the text already in this document carries the sheet
 * inside it. Reading it back out and sending it across is the whole trick.
 */
function ownStyles() {
  const id = plugin.manifest.id;
  const sheets = document.querySelectorAll(
    `style[${PLUGIN_STYLE_ATTRIBUTE}="${CSS.escape(id)}"]`
  );
  return [...sheets].map((sheet) => sheet.textContent ?? "").join("\n");
}

/** The pet inside Antigravity's own window. */
function windowSurface(data) {
  const listeners = new Set();

  petSurface(
    {
      send: (message) => fromSurface(message),
      setInteractive: () => undefined,
      setFocusable: () => undefined,
      onMessage: (listener) => {
        listeners.add(listener);
        return () => void listeners.delete(listener);
      }
    },
    { ...data, desktop: false }
  );

  const send = (message) => {
    for (const listener of [...listeners]) listener(message);
  };

  return {
    where: "window",
    send,
    close: () => {
      send({ t: "bye" });
      listeners.clear();
    }
  };
}

/**
 * How long the desktop window has to prove there is a pet standing in it.
 *
 * Generous, because it covers a window opening, a blank document loading, a
 * preload attaching, and a stylesheet the size of a sprite sheet being parsed.
 */
const HELLO_TIMEOUT_MS = 4000;

/** The pet on the desktop, or null when the window could not be opened. */
async function desktopSurface(data) {
  if (pluginDisposed || settings.home !== "desktop") {
    return null;
  }

  // Nothing in here may throw. `plugin.overlay` is the newest thing in the
  // plugin API, so a BetterGravity that predates it has no `overlay` on the
  // context at all — and a pet in the window is worth much more than an
  // exception that stops the plugin having a pet anywhere.
  let handle;
  try {
    handle = await plugin.overlay.open({
      script: petSurface,
      styles: ownStyles(),
      data: { ...data, desktop: true },
      // The screen the menu bar is on, and its work area rather than its whole
      // area, so the pet's floor is the top of the taskbar.
      display: "primary"
    });
  } catch (error) {
    handle = { ok: false, message: `${error?.message ?? error} — restart Antigravity if BetterGravity was just updated` };
  }

  if (pluginDisposed) {
    try { handle?.close?.(); } catch {}
    return null;
  }
  if (handle?.ok !== true) {
    trouble = handle?.message ?? "refused";
    plugin.log.warn(`no desktop window: ${trouble}`);
    return null;
  }

  // A window that opened is not the same as a pet that appeared: the surface
  // runs over there, out of reach of anything this side can inspect, so its own
  // greeting is what settles it. Everything else the pet says is passed straight
  // on, which is why this is the only listener the window needs.
  let alive = true;
  let off = () => undefined;
  const hello = await new Promise((resolve) => {
    const timer = setTimeout(() => resolve(null), HELLO_TIMEOUT_MS);
    off = handle.onMessage((message) => {
      if (!alive) return;
      if (message?.t === "hello") {
        clearTimeout(timer);
        resolve(message);
        return;
      }
      fromSurface(message);
    });
  });

  if (hello === null || pluginDisposed) {
    alive = false;
    off();
    trouble = "the desktop window opened but no pet appeared in it";
    plugin.log.warn(`no desktop window: ${trouble}`);
    try { handle.close(); } catch {}
    return null;
  }

  plugin.log.info(`the desktop window is ${hello.width}x${hello.height}`);

  return {
    where: "desktop",
    send: handle.send,
    close: () => {
      alive = false;
      off();
      handle.close();
    }
  };
}

/* ── Keeping the two halves in step ────────────────────────────────────────*/

/** The live surface, or null while there is none. */
let surface = null;
/** Bumped on every start, so a slow open cannot overwrite a newer one. */
let generation = 0;

/** What was last sent, so nothing is sent twice. */
let activity = [];
let working = false;
let signature = "";

/** Reported back by the pet, for the panel's status row. */
let playing = "idle";
let position = plugin.storage.get("position", null);
/** Whether the pet is out. The toolbar button flips it; it survives a restart. */
let shown = plugin.storage.get("shown", true) !== false;
/** The badge's hide/show choice belongs to the plugin, not one pet renderer. */
let activityPillsVisible = plugin.storage.get("activityPillsVisible", true) !== false;
let badgeCorner = plugin.storage.get("badgeCorner", "top-end");
/** Why there is no pet, when there is no pet. Shown in the panel. */
let trouble = "";
let pluginDisposed = false;
let latestTelemetry = null;
let telemetrySig = "";

const configOf = () => {
  if (!plugin.storage.get("sizeMigratedV121", false)) {
    if (typeof settings.size !== "number" || settings.size <= 116) {
      try { settings.size = DEFAULT_WIDTH; } catch {}
    }
    plugin.storage.set("sizeMigratedV121", true);
  }
  const effectiveSize = typeof settings.size === "number" && settings.size >= MIN_WIDTH ? settings.size : DEFAULT_WIDTH;
  return {
    size: effectiveSize,
    force: settings.force,
    sheet: selectedPet?.spritesheetDataUrl ?? settings.sheet,
    petId: selectedPet?.id ?? selectedPetId ?? "rocky",
    activity: settings.activity !== false,
    bounce: settings.bounce !== false,
    autonomousActions: settings.autonomousActions !== false,
    allowFullscreenSkill: settings.allowFullscreenSkill !== false,
    voiceAlerts: settings.voiceAlerts !== false,
    readAllMode: settings.readAllMode !== false,
    monitor: settings.monitor !== false,
    monitorCompact: settings.monitorCompact === true,
    autoCompactHandoff: settings.autoCompactHandoff === true,
    autoCompactThreshold: Math.min(95, Math.max(60, Number(settings.autoCompactThreshold) || 85))
  };
};

/** Extracts live agent step text directly from Antigravity's active DOM. */
// While Antigravity is idle the step list barely changes, so reuse the last idle scan
// for a few seconds instead of walking the whole conversation DOM on every tick.
const IDLE_DOM_SCAN_REUSE_MS = 6000;
// Status chips have few children; larger nodes are wrappers whose text is never usable.
const MAX_STATUS_NODE_CHILDREN = 24;
let lastIdleDomSteps = null;
let lastIdleDomStepsAt = 0;

function readLiveDomSteps() {
  const steps = [];
  const isBusy = document.querySelector('[data-tooltip-id="input-send-button-cancel-tooltip"], [aria-label="Stop execution"]') !== null;
  if (isBusy) {
    lastIdleDomSteps = null;
  } else if (lastIdleDomSteps && Date.now() - lastIdleDomStepsAt < IDLE_DOM_SCAN_REUSE_MS) {
    return { isBusy, steps: lastIdleDomSteps.map(step => ({ ...step })) };
  }

  // Inspect active progress / focus / tool status elements in Antigravity's conversation view
  const statusNodes = document.querySelectorAll(
    '[data-testid*="status"], [data-testid*="progress"], [data-testid*="tool"], [data-testid*="step"], [data-testid="running-items-panel"] button, [aria-live="polite"]'
  );
  const seenText = new Set();
  for (const node of statusNodes) {
    if (!(node instanceof HTMLElement)) continue;
    if (node.childElementCount > MAX_STATUS_NODE_CHILDREN) continue;
    const text = (node.textContent || "").replace(/\s+/g, " ").trim();
    if (!text || text.length < 3 || text.length > 110 || seenText.has(text)) continue;
    if (/^(stop|cancel|send|copy|retry|dismiss|hide|show|close|dừng|hủy|gửi)$/i.test(text)) continue;
    seenText.add(text);
    const low = text.toLowerCase();
    const kind =
      low.includes("browser") || low.includes("trình duyệt") || low.includes("navigate") ? "browser" :
      low.includes("read") || low.includes("đọc") || low.includes("outline") || low.includes("inspect") ? "read" :
      low.includes("edit") || low.includes("write") || low.includes("sửa") || low.includes("viết") || low.includes("apply") ? "edit" :
      low.includes("run") || low.includes("command") || low.includes("chạy") || low.includes("build") || low.includes("test") || low.includes("cargo") ? "cmd" :
      low.includes("search") || low.includes("tìm") || low.includes("grep") || low.includes("glob") ? "search" :
      low.includes("plan") || low.includes("kế hoạch") ? "plan" :
      low.includes("think") || low.includes("suy") ? "think" : "tool";
    steps.push({
      id: `dom-${steps.length}`,
      label: text,
      status: isBusy ? "running" : "done",
      kind
    });
    if (steps.length >= 4) break;
  }

  if (steps.length === 0 && isBusy) {
    const runningEntry = activity.find((e) => e.status === "running");
    steps.push({
      id: "dom-busy",
      label: runningEntry?.subtitle || runningEntry?.title || "Antigravity đang xử lý tác vụ…",
      status: "running",
      kind: "think"
    });
  }
  if (!isBusy) {
    lastIdleDomSteps = steps.map(step => ({ ...step }));
    lastIdleDomStepsAt = Date.now();
  }
  return { isBusy, steps };
}

/* ── 100% Standalone Antigravity Local LanguageServerService RPC Poller ──
 * Runs directly inside Antigravity so Context Limit, Active Model, Quota Windows,
 * and Daily Usage update continuously with 100% accuracy EVEN WHEN AMD+.exe IS CLOSED!
 */
let agNativeState = {
  quotaDueAt: 0,
  quotaBusy: false,
  ctxDueAt: 0,
  ctxBusy: false,
  lastConvId: "",
  lastOffset: null,
  rawSummary: null,
  rawStatus: null,
  email: "",
  accountTier: "",
  quotaWindows: [],
  activeConversation: null,
  todayTokens: 0,
  todayTurns: 0
};

function getAgCsrfToken() {
  try {
    return window.__APP_CONFIG__?.csrfToken || localStorage.getItem("agy_session_csrf_token") || null;
  } catch {
    return null;
  }
}

async function callAgLanguageServer(method, body) {
  const token = getAgCsrfToken();
  if (!token) return null;
  const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), 3500) : null;
  try {
    const res = await fetch(`/exa.language_server_pb.LanguageServerService/${method}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Connect-Protocol-Version": "1",
        "x-codeium-csrf-token": token
      },
      body: JSON.stringify(body || {}),
      ...(controller ? { signal: controller.signal } : {})
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function formatAgResetShort(raw) {
  if (typeof raw !== "string" || !raw.trim()) return undefined;
  const targetMs = Date.parse(raw.trim());
  if (!Number.isFinite(targetMs)) return undefined;
  const secs = Math.floor((targetMs - Date.now()) / 1000);
  if (secs <= 0) return "Sắp đặt lại";
  const days = Math.floor(secs / 86400);
  const hours = Math.floor((secs % 86400) / 3600);
  const mins = Math.max(1, Math.floor((secs % 3600) / 60));
  if (days > 0) return `Còn ${days}n ${hours}g`;
  if (hours > 0) return `Còn ${hours}g ${mins}p`;
  return `Còn ${mins}p`;
}

function parseAgTier(status) {
  const root = status?.userStatus ?? status;
  const raw =
    root?.userTier?.id ||
    root?.userTier?.name ||
    root?.planStatus?.planInfo?.planName ||
    "";
  const low = String(raw).toLowerCase();
  if (!low) return "";
  if (low.includes("ultra")) return "ULTRA";
  if (low.includes("pro")) return "PRO";
  if (low.includes("free")) return "FREE";
  return String(raw).trim().toUpperCase().slice(0, 10);
}

function parseAgQuotaWindows(summary, status) {
  const groups = summary?.response?.groups ?? summary?.groups ?? [];
  const isRetiredArgon = (id) => {
    const low = String(id || "").trim().toLowerCase();
    return low === "argon:weekly" || low === "argon:5h" ||
      (low.startsWith("gemini-argon-") && (low.endsWith("-weekly") || low.endsWith("-5h")));
  };
  const out = [];
  for (const group of groups) {
    const buckets = Array.isArray(group?.buckets) ? group.buckets : [];
    if (!buckets.length || buckets.every((b) => isRetiredArgon(b?.bucketId))) continue;
    const gName = String(group?.displayName || group?.name || "").toLowerCase();
    for (const bucket of buckets) {
      const bid = String(bucket?.bucketId || "").toLowerCase();
      if (!bid || isRetiredArgon(bid)) continue;
      const frac = Number(bucket?.remainingFraction);
      if (!Number.isFinite(frac) || frac < 0 || frac > 1) continue;
      const win = String(bucket?.window || "").toLowerCase();
      const is5h = win === "5h" || bid.endsWith("5h");
      const isWeekly = win === "weekly" || bid.endsWith("weekly");
      const is3p = bid.startsWith("3p") || gName.includes("claude") || gName.includes("3p") || gName.includes("third");
      const isCarbon = bid.includes("carbon") || gName.includes("carbon");
      const isGemini = !is3p && !isCarbon && (bid.includes("gemini") || gName.includes("gemini") || gName.includes("google"));

      let label;
      if (isGemini) label = is5h ? "5 giờ" : isWeekly ? "Tuần" : "Gemini";
      else if (is3p) label = is5h ? "Claude 5g" : isWeekly ? "Claude tuần" : "Claude";
      else if (isCarbon) label = "Carbon";
      else label = String(group?.displayName || bid).slice(0, 10);

      // Exact Math.round matching Antigravity Desktop 1:1 (0% deviation!)
      const pct = Math.round(frac * 100);
      const existing = out.find((w) => w.label === label);
      if (!existing) {
        out.push({
          label,
          remainingPercent: Math.max(0, Math.min(100, pct)),
          resetText: formatAgResetShort(bucket?.resetTime),
          _rank: isGemini && is5h ? 0 : isGemini && isWeekly ? 1 : is3p && is5h ? 2 : is3p && isWeekly ? 3 : 4
        });
      } else if (pct < existing.remainingPercent) {
        existing.remainingPercent = Math.max(0, Math.min(100, pct));
      }
    }
  }
  out.sort((a, b) => a._rank - b._rank);
  if (out.length > 0) {
    return out.slice(0, 3).map(({ _rank, ...clean }) => clean);
  }
  // Fallback to individual model configs from GetUserStatus
  const configs = status?.userStatus?.cascadeModelConfigData?.clientModelConfigs ?? [];
  const fallback = [];
  for (const cfg of configs) {
    const frac = Number(cfg?.quotaInfo?.remainingFraction);
    if (!Number.isFinite(frac) || frac < 0 || frac > 1) continue;
    const rawLabel = String(cfg?.label || cfg?.modelDisplayName || "").trim();
    const low = rawLabel.toLowerCase();
    const short = low.includes("gemini") ? "Gemini" : low.includes("claude") ? "Claude" : rawLabel.slice(0, 10);
    if (short && !fallback.some((w) => w.label === short)) {
      fallback.push({
        label: short,
        remainingPercent: Math.round(frac * 100),
        resetText: formatAgResetShort(cfg?.quotaInfo?.resetTime)
      });
    }
    if (fallback.length >= 3) break;
  }
  return fallback;
}

function readActiveModelLabelFromDom() {
  const picker = document.querySelector('[data-testid="model-selector-trigger"]');
  if (!picker) return "";
  return (
    picker.getAttribute("data-model-label")?.trim() ||
    picker.innerText?.replace(/\s+/g, " ").trim() ||
    picker.textContent?.replace(/\s+/g, " ").trim() ||
    ""
  );
}

async function pollAntigravityNativeRpc(convId, isWorkingNow) {
  const now = Date.now();
  let updated = false;

  // 1. Poll exact live Quota Summary & User Status continuously (independent of AMD+.exe!)
  if (!agNativeState.quotaBusy && now >= agNativeState.quotaDueAt) {
    agNativeState.quotaBusy = true;
    agNativeState.quotaDueAt = now + (isWorkingNow ? 6_000 : 10_000);
    try {
      const [summary, status] = await Promise.all([
        callAgLanguageServer("RetrieveUserQuotaSummary", {}),
        callAgLanguageServer("GetUserStatus", {})
      ]);
      if (summary) agNativeState.rawSummary = summary;
      if (status) agNativeState.rawStatus = status;
      if (summary || status) {
        const root = status?.userStatus ?? status;
        const email = String(root?.email || root?.userInfo?.email || "").trim();
        if (email) agNativeState.email = email;
        const tier = parseAgTier(status);
        if (tier) agNativeState.accountTier = tier;
        const windows = parseAgQuotaWindows(agNativeState.rawSummary, agNativeState.rawStatus);
        if (windows.length > 0) agNativeState.quotaWindows = windows;
        updated = true;
      } else {
        agNativeState.quotaDueAt = now + 3_000;
      }
    } finally {
      agNativeState.quotaBusy = false;
    }
  }

  // 2. Poll exact live Context Window (`estimatedTokensUsed / maxContextTokens`) & active Trajectory Steps continuously
  let effectiveConvId = (convId || "").trim();
  if (!effectiveConvId) {
    const urlMatch = /\/c\/([a-zA-Z0-9_-]{8,})/.exec(location.pathname || "");
    if (urlMatch) effectiveConvId = urlMatch[1];
    else if (agNativeState.lastConvId) effectiveConvId = agNativeState.lastConvId;
  }
  if (effectiveConvId && effectiveConvId !== agNativeState.lastConvId) {
    agNativeState.lastConvId = effectiveConvId;
    agNativeState.lastOffset = null;
    agNativeState.ctxDueAt = 0;
  }

  if (effectiveConvId && !agNativeState.ctxBusy && now >= agNativeState.ctxDueAt) {
    agNativeState.ctxBusy = true;
    agNativeState.ctxDueAt = now + (isWorkingNow ? 1200 : 2400);
    try {
      let totalMetaCount = 0;
      let offset = agNativeState.lastOffset;
      let trajSteps = [];
      if (offset === null || isWorkingNow) {
        const traj = await callAgLanguageServer("GetCascadeTrajectory", {
          cascadeId: effectiveConvId,
          trajectoryVerbosity: "CLIENT_TRAJECTORY_VERBOSITY_PROD_UI",
          disableRehydration: true
        });
        const count = Number(traj?.numTotalGeneratorMetadata ?? traj?.trajectory?.generatorMetadata?.length);
        if (Number.isSafeInteger(count) && count >= 0) {
          totalMetaCount = count;
          if (offset === null) offset = Math.max(0, count - 16);
        }
        const rawSteps = Array.isArray(traj?.trajectory?.steps) ? traj.trajectory.steps : [];
        if (rawSteps.length > 0) {
          const tail = rawSteps.slice(-4);
          trajSteps = tail.map((st, idx) => {
            const stType = String(st?.type || st?.stepType || "").toLowerCase();
            const stStatusRaw = String(st?.status || "").toLowerCase();
            const status = stStatusRaw.includes("wait")
              ? "waiting"
              : stStatusRaw.includes("err") || stStatusRaw.includes("fail")
                ? "error"
                : stStatusRaw.includes("run") || stStatusRaw.includes("progress") || stStatusRaw.includes("pending")
                  ? "running"
                  : "done";
            const filePath =
              st?.viewFile?.absolutePath ||
              st?.codeAction?.targetFile ||
              st?.writeToFile?.targetFile ||
              st?.editFile?.path ||
              st?.metadata?.toolCall?.argumentsJson?.match?.(/"(?:Path|path|TargetFile|AbsolutePath)"\s*:\s*"([^"]+)"/)?.[1] ||
              "";
            const baseFile = filePath ? String(filePath).split(/[\\/]/).pop() : "";
            const cmdLine =
              st?.runCommand?.commandLine ||
              st?.metadata?.toolCall?.argumentsJson?.match?.(/"(?:CommandLine|command)"\s*:\s*"([^"]+)"/)?.[1] ||
              "";
            const queryText =
              st?.grepSearch?.query ||
              st?.findByName?.pattern ||
              st?.searchWeb?.query ||
              "";
            let kind = "tool";
            let label = "Đang xử lý bước";
            let detail = baseFile || (cmdLine ? String(cmdLine).slice(0, 42) : queryText ? String(queryText).slice(0, 42) : "");
            if (stType.includes("view") || stType.includes("read") || stType.includes("outline")) {
              kind = "read"; label = "Đọc mã nguồn";
            } else if (stType.includes("edit") || stType.includes("write") || stType.includes("replace") || stType.includes("code_action")) {
              kind = "edit"; label = "Chỉnh sửa tệp";
            } else if (stType.includes("command") || stType.includes("terminal") || stType.includes("check")) {
              kind = "cmd"; label = "Chạy lệnh";
            } else if (stType.includes("search") || stType.includes("grep") || stType.includes("find")) {
              kind = "search"; label = "Tìm kiếm mã nguồn";
            } else if (stType.includes("browser") || stType.includes("web")) {
              kind = "browser"; label = "Trình duyệt / Web";
            } else if (stType.includes("plan") || stType.includes("task") || stType.includes("boundary")) {
              kind = "plan"; label = "Lập kế hoạch";
            } else if (stType.includes("planner") || stType.includes("think")) {
              kind = "think"; label = "Phân tích & suy luận";
            }
            return {
              id: `traj-${rawSteps.length - tail.length + idx}`,
              kind,
              label,
              ...(detail ? { detail } : {}),
              status
            };
          });
          agNativeState.liveTrajSteps = trajSteps;
        }
      }
      if (offset !== null) {
        const metaRes = await callAgLanguageServer("GetCascadeTrajectoryGeneratorMetadata", {
          cascadeId: effectiveConvId,
          generatorMetadataOffset: offset,
          includeMessages: false
        });
        const rows = Array.isArray(metaRes?.generatorMetadata) ? metaRes.generatorMetadata : [];
        agNativeState.lastOffset = !rows.length && offset > 0 ? null : Math.max(0, offset + rows.length - 16);

        let usedTokens = null;
        let maxTokens = null;
        let modelName = readActiveModelLabelFromDom();
        let batchTokens = 0;
        let validTurns = 0;

        for (let i = rows.length - 1; i >= 0; i--) {
          const row = rows[i];
          const chatModel = row?.chatModel;
          if (!chatModel) continue;
          const retry = Array.isArray(chatModel.retryInfos) ? chatModel.retryInfos[chatModel.retryInfos.length - 1] : null;
          if (chatModel.error || retry?.error || row.error) continue;
          validTurns += 1;

          const usage = retry?.usage ?? chatModel.usage;
          const inTok = Number(usage?.inputTokens) || 0;
          const outTok = Number(usage?.outputTokens) || 0;
          batchTokens += inTok + outTok;

          if (!modelName) {
            modelName = String(chatModel.modelDisplayName || chatModel.responseModel || "").trim();
          }
          if (usedTokens === null) {
            const cw = chatModel.chatStartMetadata?.contextWindowMetadata;
            const est = Number(cw?.estimatedTokensUsed);
            const mx = Number(cw?.maxContextTokens);
            if (Number.isFinite(est) && est >= 0 && Number.isFinite(mx) && mx > 0) {
              usedTokens = Math.round(est);
              maxTokens = Math.round(mx);
            } else if (inTok > 0) {
              usedTokens = inTok;
              const lowM = modelName.toLowerCase();
              maxTokens = lowM.includes("claude") ? 200_000 : lowM.includes("gpt") ? 128_000 : 1_000_000;
            }
          }
        }

        if (usedTokens !== null && maxTokens > 0) {
          const pct = Math.min(100, Math.max(0, Math.round((usedTokens / maxTokens) * 1000) / 10));
          const turnCount = Math.max(totalMetaCount, offset + rows.length, validTurns);
          agNativeState.activeConversation = {
            conversationId: effectiveConvId,
            ...(modelName ? { modelDisplayName: modelName } : {}),
            latestContextTokens: usedTokens,
            contextLimitTokens: maxTokens,
            contextPercent: pct,
            totalTokens: Math.max(usedTokens, batchTokens),
            turnCount
          };
          updated = true;
        }
      }
    } finally {
      agNativeState.ctxBusy = false;
    }
  }

  // 3. Persist standalone live telemetry & sync 0%-drift quota bridge via Electron main process
  if (updated && plugin.telemetry?.publishLive) {
    try {
      const totals = await plugin.telemetry.publishLive({
        updatedAtMs: Date.now(),
        ...(agNativeState.email ? { email: agNativeState.email } : {}),
        ...(agNativeState.accountTier ? { accountTier: agNativeState.accountTier } : {}),
        quotaWindows: agNativeState.quotaWindows,
        ...(agNativeState.activeConversation ? { activeConversation: agNativeState.activeConversation } : {}),
        ...(agNativeState.rawSummary ? { rawSummary: agNativeState.rawSummary } : {}),
        ...(agNativeState.rawStatus ? { rawStatus: agNativeState.rawStatus } : {})
      });
      if (totals) {
        agNativeState.todayTokens = Number(totals.todayTokens) || agNativeState.todayTokens;
        agNativeState.todayTurns = Number(totals.todayTurns) || agNativeState.todayTurns;
      }
    } catch {
      // Ignore bridge write failures.
    }
  }
}

/* ── Live Employee Full-Output Reader (reads everything Antigravity writes/displays) ── */
const liveReaderState = {
  convId: "",
  seeded: false,
  seenBlocks: new Set(),
  lastTailText: "",
  lastSentTailLen: 0,
  tailStableTicks: 0
};

function cleanTextForEmployeeSpeech(raw) {
  if (!raw) return "";
  return String(raw)
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/https?:\/\/\S+/g, " ")
    .replace(/file:\/\/\/\S+/g, " ")
    .replace(/[#*_~>|]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function splitIntoSpeakableSentences(text) {
  const clean = cleanTextForEmployeeSpeech(text);
  if (clean.length < 4) return [];
  const rawParts = clean.split(/(?<=[.!?…\n])\s+/).map((s) => s.trim()).filter(Boolean);
  const out = [];
  for (const part of rawParts) {
    if (part.length <= 185) {
      out.push(part);
    } else {
      const words = part.split(/\s+/);
      let buf = "";
      for (const w of words) {
        if ((buf + " " + w).trim().length > 170) {
          if (buf) out.push(buf.trim());
          buf = w;
        } else {
          buf = (buf + " " + w).trim();
        }
      }
      if (buf) out.push(buf.trim());
    }
  }
  return out.filter((s) => s.length >= 4);
}

function pollLiveEmployeeReader(convId) {
  if (pluginDisposed || surface === null || settings.readAllMode === false || settings.voiceAlerts === false) {
    return;
  }
  const effectiveConv = String(convId || location.pathname || "default");
  const view = document.querySelector(VIEW) || document.body;
  if (!view) return;
  const replyNodes = Array.from(view.querySelectorAll(VIEW_REPLY));

  if (effectiveConv !== liveReaderState.convId) {
    liveReaderState.convId = effectiveConv;
    liveReaderState.seeded = false;
    liveReaderState.seenBlocks.clear();
    liveReaderState.lastTailText = "";
    liveReaderState.lastSentTailLen = 0;
    liveReaderState.tailStableTicks = 0;
  }

  // First read on a conversation: seed existing history so we don't read old messages
  if (!liveReaderState.seeded) {
    liveReaderState.seeded = true;
    for (const node of replyNodes) {
      const txt = cleanTextForEmployeeSpeech(node.textContent || "");
      if (txt) liveReaderState.seenBlocks.add(txt.slice(0, 120) + "|" + txt.length);
    }
    const lastNode = replyNodes[replyNodes.length - 1];
    const lastTxt = lastNode ? cleanTextForEmployeeSpeech(lastNode.textContent || "") : "";
    liveReaderState.lastTailText = lastTxt;
    liveReaderState.lastSentTailLen = lastTxt.length;
    return;
  }

  if (replyNodes.length === 0) return;
  const latestNode = replyNodes[replyNodes.length - 1];
  const fullText = cleanTextForEmployeeSpeech(latestNode?.textContent || "");
  if (!fullText) return;

  // Detect brand-new reply block
  if (!fullText.startsWith(liveReaderState.lastTailText.slice(0, Math.min(48, liveReaderState.lastTailText.length)))) {
    liveReaderState.lastTailText = "";
    liveReaderState.lastSentTailLen = 0;
    liveReaderState.tailStableTicks = 0;
  }

  if (fullText === liveReaderState.lastTailText) {
    liveReaderState.tailStableTicks += 1;
  } else {
    liveReaderState.lastTailText = fullText;
    liveReaderState.tailStableTicks = 0;
  }

  const unread = fullText.slice(liveReaderState.lastSentTailLen).trim();
  if (unread.length < 4) return;

  // Stream finished sentences right away while Antigravity is still typing,
  // and flush the remaining tail once output pauses/finishes (1 tick stable or !working)
  const lastEndIdx = Math.max(unread.lastIndexOf("."), unread.lastIndexOf("!"), unread.lastIndexOf("?"), unread.lastIndexOf("…"));
  let toRead = "";
  if (lastEndIdx >= 12) {
    toRead = unread.slice(0, lastEndIdx + 1);
    liveReaderState.lastSentTailLen += lastEndIdx + 1;
  } else if (!working || liveReaderState.tailStableTicks >= 1) {
    toRead = unread;
    liveReaderState.lastSentTailLen = fullText.length;
  }

  if (toRead) {
    const chunks = splitIntoSpeakableSentences(toRead);
    if (chunks.length > 0) {
      surface.send({ t: "live-read", chunks, convId: effectiveConv });
    }
  }
}

async function refreshTelemetry(pushNow = true) {
  if (pluginDisposed || settings.monitor === false) return;
  try {
    const convId = typeof currentId === "function" ? currentId() : "";
    pollLiveEmployeeReader(convId);
    const dom = readLiveDomSteps();
    const isWorkingNow = working || dom.isBusy;

    // Query Antigravity's own live LanguageServerService RPC directly (works 100% even when AMD+ is closed!)
    await pollAntigravityNativeRpc(convId, isWorkingNow);

    const diskTel = plugin.telemetry ? await plugin.telemetry.read(convId) : null;
    const diskSteps = Array.isArray(diskTel?.activeConversation?.steps) ? diskTel.activeConversation.steps : [];
    const trajSteps = Array.isArray(agNativeState.liveTrajSteps) ? agNativeState.liveTrajSteps : [];
    const mergedSteps = trajSteps.length > 0
      ? [...trajSteps.slice(-3), ...dom.steps.slice(-1)].slice(-4)
      : dom.steps.length > 0
        ? [...diskSteps.slice(-3), ...dom.steps].slice(-4)
        : diskSteps.slice(-4);

    // Always prefer live Antigravity RPC Context & Quota over stale AMD+ disk snapshots
    const liveConv =
      agNativeState.activeConversation && (!convId || agNativeState.activeConversation.conversationId === convId)
        ? { ...agNativeState.activeConversation, steps: mergedSteps }
        : diskTel?.activeConversation;
    const liveQuotas =
      agNativeState.quotaWindows.length > 0
        ? agNativeState.quotaWindows
        : Array.isArray(diskTel?.quotaWindows)
          ? diskTel.quotaWindows
          : [];
    const liveTier = agNativeState.accountTier || diskTel?.accountTier || "";
    const liveModelName = readActiveModelLabelFromDom() || liveConv?.modelDisplayName || "";

    const combined = {
      ...(diskTel || { updatedAtMs: Date.now(), amdConnected: false, quotaWindows: [], todayTokens: 0, todayTurns: 0 }),
      updatedAtMs: Date.now(),
      ...(liveTier ? { accountTier: liveTier } : {}),
      ...(liveModelName ? { modelDisplayName: liveModelName } : {}),
      quotaWindows: liveQuotas,
      todayTokens: Math.max(Number(diskTel?.todayTokens) || 0, agNativeState.todayTokens || 0),
      todayTurns: Math.max(Number(diskTel?.todayTurns) || 0, agNativeState.todayTurns || 0),
      ...(liveConv ? { activeConversation: liveConv } : {}),
      isWorking: isWorkingNow,
      liveSteps: mergedSteps,
      autoCompactStatus: autoCompactStatusText
    };
    maybeScheduleAutoCompactHandoff(combined);
    const nextSig = JSON.stringify([
      combined.isWorking,
      combined.accountTier,
      combined.modelDisplayName,
      combined.todayTokens,
      combined.todayTurns,
      combined.autoCompactStatus,
      combined.activeConversation?.conversationId,
      combined.activeConversation?.latestContextTokens,
      combined.activeConversation?.contextLimitTokens,
      combined.activeConversation?.modelDisplayName,
      combined.quotaWindows?.map((q) => [q.label, q.remainingPercent, q.resetText]),
      mergedSteps.map((s) => [s.label, s.detail, s.status])
    ]);
    latestTelemetry = combined;
    if (pushNow && surface !== null && nextSig !== telemetrySig) {
      telemetrySig = nextSig;
      surface.send({ t: "telemetry", telemetry: combined });
    }
  } catch {
    // Telemetry errors must never disrupt the pet.
  }
}

/** Focus the host renderer after the desktop surface raises its native window. */
const raise = () => {
  try {
    window.focus();
  } catch {}
};

/**
 * Codex's mascot opens or focuses the app when it is clicked rather than dragged.
 * Inside one window the nearest thing to that is the composer, which is where a
 * click on the pet was most likely meant to go.
 */
function focusComposer() {
  raise();
  const target = composerField() ?? document.querySelector(COMPOSER);
  if (target instanceof HTMLElement) target.focus();
}

/** Where text typed at the pet has to end up. */
function composerField() {
  const box = document.querySelector(COMPOSER);
  if (box === null) return null;
  // The labelled editable by name first. `agent-input-box` also holds a hidden
  // `<input>` for attachments, and while document order happens to put the
  // editable ahead of it, naming the one that is wanted is not something to
  // leave to document order.
  const field =
    box.querySelector(COMPOSER_FIELD) ??
    box.querySelector('textarea, [contenteditable="true"], input');
  return field instanceof HTMLElement ? field : null;
}

/** Codex opens the thread a notification belongs to. This is that click. */
function openThread(key) {
  closePetLibrary();
  if (key === GREETING_KEY) {
    focusComposer();
    return true;
  }

  // If key belongs to a subagent or child trajectory, resolve to its root conversation
  const store = findHostStore();
  const state = store?.getState();
  const summary = state?.trajectorySummaries?.summaries?.[key];
  const rootId = (summary?.trajectoryMetadata?.rootConversationId && summary.trajectoryMetadata.rootConversationId !== key)
    ? summary.trajectoryMetadata.rootConversationId
    : (summary?.trajectoryMetadata?.parentConversationId && summary.trajectoryMetadata.parentConversationId !== key)
      ? summary.trajectoryMetadata.parentConversationId
      : key;

  const id = currentId();
  if (rootId === CURRENT_KEY || (id !== "" && rootId === id)) {
    raise();
    return true;
  }

  // 1. Try DOM row anchor first
  const known = found.get(rootId);
  const row = known?.isConnected && (known.getAttribute(ROW_ID) === rootId || rootId.startsWith("row:"))
    ? known
    : [...document.querySelectorAll(ROW)].find((item) => item.getAttribute(ROW_ID) === rootId);
  if (row instanceof HTMLElement) {
    const link = row.querySelector(ROW_LINK);
    (link instanceof HTMLElement ? link : row).click();
    return true;
  }

  // 2. If not in DOM, verify it exists in store before attempting router or history navigation
  const targetSummary = state?.trajectorySummaries?.summaries?.[rootId] || summary;
  if (targetSummary) {
    const projectId = targetSummary.trajectoryMetadata?.projectId;
    const targetPath = (projectId && projectId !== "outside-of-project")
      ? `/c/${rootId}?section=${projectId}`
      : `/c/${rootId}`;

    const router = findRouter();
    if (router && typeof router.navigate === "function") {
      try {
        router.navigate({ to: targetPath });
        return true;
      } catch {}
    }
    try {
      history.pushState(null, "", targetPath);
      window.dispatchEvent(new PopStateEvent("popstate"));
      return true;
    } catch {}
  }

  return false;
}

/**
 * The same click, then a wait for it to land.
 *
 * Everything a card's controls do is aimed at one thread, but the composer and its
 * stop button only ever speak for the thread on screen. Wait for its actual id;
 * a fixed number of frames can leave the previous thread's composer in place.
 */
async function selectThread(key) {
  const store = findHostStore();
  const summary = store?.getState()?.trajectorySummaries?.summaries?.[key];
  const targetKey = (summary?.trajectoryMetadata?.rootConversationId && summary.trajectoryMetadata.rootConversationId !== key)
    ? summary.trajectoryMetadata.rootConversationId
    : (summary?.trajectoryMetadata?.parentConversationId && summary.trajectoryMetadata.parentConversationId !== key)
      ? summary.trajectoryMetadata.parentConversationId
      : key;

  const expected = targetKey === CURRENT_KEY ? currentId() : targetKey;
  if (!openThread(targetKey)) {
    plugin.log.warn("the requested conversation is no longer available");
    return false;
  }
  const deadline = Date.now() + HOST_WAIT_MS;
  while (currentId() !== expected) {
    if (Date.now() >= deadline) {
      plugin.log.warn("the requested conversation did not open");
      return false;
    }
    await tick();
  }
  return true;
}

/**
 * Putting text in the composer as though it were typed.
 *
 * A framework-managed field ignores a plain `field.value = text`, because what it
 * compares against is the value it last wrote to the node. Going through the
 * prototype's own setter and then announcing an `input` is the assignment it
 * notices. A contenteditable one wants `insertText`, which travels the same path a
 * keypress does, so whatever is listening for `beforeinput` still hears it.
 */
function typeInto(field, text) {
  field.focus();
  if (field instanceof HTMLTextAreaElement || field instanceof HTMLInputElement) {
    const setter = Object.getOwnPropertyDescriptor(field.constructor.prototype, "value")?.set;
    if (setter === undefined) return false;
    setter.call(field, text);
    field.dispatchEvent(new Event("input", { bubbles: true }));
    return true;
  }
  window.getSelection()?.selectAllChildren(field);
  return document.execCommand("insertText", false, text);
}

/** Enter, as three events, because a composer may be watching any of them. */
function pressEnter(field) {
  for (const type of ["keydown", "keypress", "keyup"]) {
    field.dispatchEvent(
      new KeyboardEvent(type, {
        key: "Enter",
        code: "Enter",
        keyCode: 13,
        which: 13,
        bubbles: true,
        cancelable: true
      })
    );
  }
}

/**
 * A yield that gives the workbench a turn to render in.
 *
 * setTimeout and not requestAnimationFrame: when the pet is on the desktop, Antigravity's
 * own window may be minimised, and a window nobody is painting has no frames at
 * all — a rAF chain there simply stops. A timer is throttled in that state but it
 * is not stopped, and every wait below is bounded by the wall clock rather than by
 * a count of ticks, so fewer ticks costs nothing but precision.
 */
const tick = () => new Promise((resolve) => setTimeout(resolve, 16));

/** Whether a control is refusing to be pressed. */
const refusing = (element) =>
  element.hasAttribute("disabled") || element.getAttribute("aria-disabled") === "true";

/** How long to give the workbench to swap a view in, or to enable a button. */
const HOST_WAIT_MS = 1500;

const projectlessHome = () => {
  const section = new URLSearchParams(location.search).get("section");
  return currentId() === "" && location.pathname === "/" &&
    (section === null || section === "outside-of-project");
};

/**
 * Codex's projectless create, as a click.
 *
 * `target: { type: "projectless" }` (page 1859) is a conversation belonging to no
 * project, and Antigravity's equivalent is the sidebar's own new-conversation
 * control: an `<a href="/">`, so it navigates to the root rather than into a
 * project's route, and what comes out lands under Conversations. Clicking the
 * anchor rather than assigning `location.href` is deliberate — the workbench
 * routes it, and a navigation would reload the window the plugin is running in.
 */
async function newConversation(keepPetLibrary = false) {
  raise();
  const link = document.querySelector(NEW_CHAT);
  if (!(link instanceof HTMLElement)) {
    plugin.log.warn("no new-conversation control: nowhere to start a chat");
    return false;
  }
  // Gemini App routes ordinary clicks to the selected Chat/Work experience.
  // The pet's unaimed chat must explicitly request Conversations in either mode.
  const activation = new MouseEvent("click", { bubbles: true, cancelable: true });
  Object.defineProperty(activation, "betterGravityProjectless", { value: true });
  if (keepPetLibrary) Object.defineProperty(activation, "betterGravityKeepPetLibrary", { value: true });
  link.dispatchEvent(activation);
  const deadline = Date.now() + HOST_WAIT_MS;
  while (!projectlessHome()) {
    if (Date.now() >= deadline) {
      plugin.log.warn("the new conversation did not open");
      return false;
    }
    await tick();
  }
  return true;
}

/** The composer's editable, waited for — a new conversation has to render first. */
async function waitForComposer(stillSelected) {
  const deadline = Date.now() + HOST_WAIT_MS;
  for (;;) {
    if (!stillSelected()) return null;
    const field = composerField();
    if (field !== null) return field;
    if (Date.now() >= deadline) return null;
    await tick();
  }
}

/**
 * Presses the composer's own send button, once it is willing to be pressed.
 *
 * This is the part that was holding back. Antigravity's send button is a real
 * `<button>` carrying a real `disabled` attribute while there is nothing to send,
 * and a click on a disabled button is not a suppressed event — it is no event, so
 * nothing hears it. Whatever manages the composer needs a render to notice the
 * text that was just put in it, which is what the wait is for.
 *
 * A disabled button must not be bypassed with Enter. The fallback only applies
 * when this composer has no send or cancel control at all.
 */
async function sendComposer(field, stillSelected) {
  const deadline = Date.now() + HOST_WAIT_MS;
  for (;;) {
    if (!stillSelected() || !field.isConnected || composerField() !== field) {
      plugin.log.warn("the conversation changed before the question could be sent");
      return false;
    }
    const button = document.querySelector(SENDING);
    if (button instanceof HTMLElement && !refusing(button)) {
      button.click();
      return true;
    }
    if (Date.now() >= deadline) break;
    await tick();
  }
  if (document.querySelector(SENDING) === null && document.querySelector(STOPPING) === null) {
    plugin.log.warn("the send button never came up; pressing Enter instead");
    pressEnter(field);
  } else {
    plugin.log.warn("the send control is not ready; the question is still in the composer");
  }
  return false;
}

/**
 * The chat pill: a question asked at the pet.
 *
 * Two paths, and they are Codex's two. Aimed at a card — its reply control — the
 * question is a follow-up in that thread, so the thread is selected first and the
 * composer already on screen is the one it goes to. Unaimed, it is a new
 * conversation: Fr() (page 2937) takes text and nothing else and hands it to a
 * create call targeting nothing, so there is no thread to select and asking the
 * front of the list would be inventing one.
 */
async function askThread(key, text) {
  const followUp = typeof key === "string" && key.length > 0;
  const selected = followUp ? await selectThread(key) : await newConversation();
  if (!selected) return false;
  const expected = followUp && key !== CURRENT_KEY ? key : currentId();
  const stillSelected = () => currentId() === expected && (followUp || projectlessHome());

  const field = await waitForComposer(stillSelected);
  if (field === null) {
    plugin.log.warn("nowhere to put the question: no composer");
    return false;
  }
  if (!typeInto(field, text)) {
    plugin.log.warn("the composer would not take the question");
    return false;
  }
  return sendComposer(field, stillSelected);
}

/** The stop control. The composer's cancel button is the only thing that can. */
async function stopThread(key) {
  const expected = key === CURRENT_KEY ? currentId() : key;
  if (!(await selectThread(key)) || currentId() !== expected) return;
  const button = document.querySelector(STOPPING);
  if (button instanceof HTMLElement) button.click();
}


/**
 * The close and tick controls. Told to the pet at once rather than left to the
 * poll, because the card is already gone as far as the person who pressed it is
 * concerned, and two seconds of it sitting there would read as a dead button.
 */
function dismiss(key) {
  const entry = activity.find((item) => item.key === key);
  if (entry === undefined) return;
  dismissed.set(key, entry.updatedAtMs);
  activity = activity.filter((item) => item.key !== key);
  signature = signatureOf(activity, working);
  surface?.send({ t: "activity", entries: activity, working });
}

/* ── AMD+ Auto-Compact & New-Chat Handoff Controller ────────────────────── */
let autoCompactInFlight = false;
let autoCompactStatusText = "";
let autoCompactStatusTimer = null;
const autoCompactedConversations = new Set();

function setAutoCompactHudStatus(msg, clearAfterMs = 0) {
  autoCompactStatusText = msg || "";
  if (autoCompactStatusTimer) {
    clearTimeout(autoCompactStatusTimer);
    autoCompactStatusTimer = null;
  }
  if (clearAfterMs > 0) {
    autoCompactStatusTimer = setTimeout(() => {
      autoCompactStatusText = "";
      autoCompactStatusTimer = null;
      void refreshTelemetry(true);
    }, clearAfterMs);
  }
  void refreshTelemetry(true);
}

function buildAutoHandoffCapsule(sourceConvId, ctxPct) {
  const titleEl = document.querySelector('[data-testid="conversation-title"], header h1, header h2');
  const title = (titleEl?.textContent || currentTitle?.() || "").replace(/\s+/g, " ").trim().slice(0, 140);
  const projectEl = document.querySelector('[data-testid="project-selector-trigger"]');
  const projectName = (projectEl?.textContent || "").replace(/\s+/g, " ").trim().slice(0, 80);

  const userNodes = Array.from(document.querySelectorAll(VIEW_SENT));
  const recentUsers = userNodes
    .slice(-2)
    .map((el) => textOf(el).slice(0, 360))
    .filter(Boolean);

  const replyNodes = Array.from(document.querySelectorAll(VIEW_REPLY));
  const lastReply = replyNodes.length > 0 ? textOf(replyNodes[replyNodes.length - 1]).slice(0, 950) : "";

  const codeChips = Array.from(document.querySelectorAll(`${VIEW} code`))
    .map((el) => (el.textContent || "").trim())
    .filter((t) => t.length >= 4 && t.length <= 100 && /[./\\]/.test(t));
  const uniqueFiles = Array.from(new Set(codeChips)).slice(-14);

  const lines = [
    `<AMD_AUTO_HANDOFF_V2 source_conversation="${sourceConvId || "unknown"}" context_pct="${Math.round(ctxPct)}%">`,
    title ? `- Cuộc trò chuyện trước: ${title}` : "",
    projectName ? `- Dự án / Workspace: ${projectName}` : "",
    uniqueFiles.length > 0 ? `- Tệp / Biểu tượng liên quan gần nhất: ${uniqueFiles.join(", ")}` : "",
    recentUsers.length > 0
      ? `- Yêu cầu gần nhất của người dùng:\n${recentUsers.map((u, i) => `  ${i + 1}. ${u}`).join("\n")}`
      : "",
    lastReply ? `- Tiến độ & kết quả vừa hoàn tất ở lượt cuối:\n  ${lastReply}` : "",
    `</AMD_AUTO_HANDOFF_V2>`,
    "",
    "Phiên trước đã chạm ngưỡng Context nên AMD+ Pets đã tự động nén và chuyển sang cuộc trò chuyện mới này. Hãy đọc kỹ <AMD_AUTO_HANDOFF_V2> (kèm `ctx_resume` / `ctx_task_scope` nếu cần) rồi tiếp tục thực hiện ngay bước kế tiếp còn dang dở, không lặp lại phần đã xong."
  ].filter((line) => line !== "");

  return lines.join("\n").slice(0, 3600);
}

function isAntigravityBusyNow() {
  if (working) return true;
  return (
    document.querySelector(
      `${STOPPING}, [data-testid="input-cancel-button"], [data-testid="stop-button"], [aria-label="Stop execution"]`
    ) !== null
  );
}

async function runAutoCompactAndNewChat(sourceConvId, ctxPct) {
  if (autoCompactInFlight || pluginDisposed) return;
  autoCompactInFlight = true;
  try {
    // 1. Idle Gate: đợi AI hoàn tất câu trả lời hiện tại (tối đa 90 giây)
    const waitDeadline = Date.now() + 90_000;
    while (isAntigravityBusyNow()) {
      if (pluginDisposed || settings.autoCompactHandoff !== true) {
        setAutoCompactHudStatus("", 0);
        return;
      }
      if (Date.now() >= waitDeadline) {
        setAutoCompactHudStatus("⏱ Chờ quá 90s — bỏ qua tự nén lượt này", 5000);
        return;
      }
      setAutoCompactHudStatus(`⚡ Context ${Math.round(ctxPct)}% — chờ AI xong lượt để tự nén & mở chat mới...`);
      await new Promise((r) => setTimeout(r, 1500));
    }

    if (pluginDisposed || settings.autoCompactHandoff !== true) {
      setAutoCompactHudStatus("", 0);
      return;
    }

    // 2. Nén cuộc trò chuyện hiện tại thành Gói Bàn Giao V2.0
    setAutoCompactHudStatus("✨ Đang nén ngữ cảnh phiên hiện tại...");
    const handoffPrompt = buildAutoHandoffCapsule(sourceConvId, ctxPct);

    // 3. Tự tạo cuộc trò chuyện mới bằng nút chính thức của Antigravity
    setAutoCompactHudStatus("✨ Đang mở cuộc trò chuyện mới...");
    const opened = await newConversation(false);
    if (!opened) {
      const btn = document.querySelector(NEW_CHAT);
      if (btn instanceof HTMLElement) {
        btn.click();
        await new Promise((r) => setTimeout(r, 800));
      } else {
        setAutoCompactHudStatus("⚠️ Không tìm thấy nút tạo hội thoại mới", 6000);
        return;
      }
    }

    // 4. Đợi ô nhập [data-testid="agent-input-box"] [contenteditable="true"] sẵn sàng
    const field =
      (await waitForComposer(() => !pluginDisposed)) ||
      document.querySelector('[data-testid="agent-input-box"] [contenteditable="true"]');
    if (!(field instanceof HTMLElement)) {
      setAutoCompactHudStatus("⚠️ Chưa nhận diện được ô nhập tin nhắn mới", 6000);
      return;
    }

    // 5. Tự điền bản nén & tự bấm nút gửi [data-testid="send-button"]
    setAutoCompactHudStatus("🚀 Đang gửi gói bàn giao sang cuộc trò chuyện mới...");
    if (!typeInto(field, handoffPrompt)) {
      field.focus();
      try {
        document.execCommand("insertText", false, handoffPrompt);
      } catch {
        field.textContent = handoffPrompt;
        field.dispatchEvent(new Event("input", { bubbles: true }));
      }
    }

    const sent = await sendComposer(field, () => !pluginDisposed);
    if (sent) {
      if (sourceConvId) autoCompactedConversations.add(sourceConvId);
      setAutoCompactHudStatus("✅ Đã tự nén & chuyển sang cuộc trò chuyện mới!", 7000);
      try {
        plugin.ui?.toast?.({
          title: "AMD+ Pets: Đã tự nén & chuyển hội thoại mới",
          body: `Phiên cũ đạt ${Math.round(ctxPct)}% Context — đã bàn giao tự động sang cuộc trò chuyện mới.`,
          kind: "success",
          duration: 5000
        });
      } catch {}
    } else {
      setAutoCompactHudStatus("⚠️ Đã điền gói nén — bấm Gửi nếu cần chạy ngay", 7000);
    }
  } catch (err) {
    plugin.log.warn(`auto-compact-handoff failed: ${err?.message || err}`);
    setAutoCompactHudStatus("⚠️ Lỗi khi tự nén & chuyển chat mới", 6000);
  } finally {
    autoCompactInFlight = false;
  }
}

function maybeScheduleAutoCompactHandoff(telemetry) {
  if (pluginDisposed || autoCompactInFlight) return;
  if (settings.autoCompactHandoff !== true) return;
  const conv = telemetry?.activeConversation;
  if (!conv) return;
  const used = Number(conv.latestContextTokens) || 0;
  const limit = Math.max(1, Number(conv.contextLimitTokens) || 1_000_000);
  const pct = Math.min(100, Math.max(0, Number(conv.contextPercent) || (used / limit) * 100));
  const threshold = Math.min(95, Math.max(60, Number(settings.autoCompactThreshold) || 85));
  if (used <= 0 || pct < threshold) return;

  const convId = String(conv.conversationId || currentId() || "").trim();
  if (!convId || autoCompactedConversations.has(convId)) return;

  void runAutoCompactAndNewChat(convId, pct);
}

/** Everything the pet sends back. */
function fromSurface(message) {
  if (message === null || typeof message !== "object") return;
  // Older runtimes forward this request instead of handling a native popup.
  // Keep their menu usable until the host's next runtime update.
  if (message.type === "bettergravity:overlay-context-menu") {
    surface?.send({ type: "bettergravity:overlay-context-menu-result", requestId: message.requestId, unsupported: true });
    return;
  }

  switch (message.t) {
    case "hide": {
      setShown(false);
      break;
    }
    case "monitor-compact": {
      if (typeof message.compact === "boolean") {
        plugin.settings.set("monitorCompact", message.compact);
      }
      break;
    }
    case "voice-alerts": {
      if (typeof message.enabled === "boolean") {
        plugin.settings.set("voiceAlerts", message.enabled);
      }
      break;
    }
    case "read-all-mode": {
      if (typeof message.enabled === "boolean") {
        plugin.settings.set("readAllMode", message.enabled);
      }
      break;
    }
    case "auto-compact-handoff": {
      if (typeof message.enabled === "boolean") {
        plugin.settings.set("autoCompactHandoff", message.enabled);
      }
      if (typeof message.threshold === "number" && Number.isFinite(message.threshold)) {
        const clamped = Math.min(95, Math.max(60, Math.round(message.threshold)));
        plugin.settings.set("autoCompactThreshold", clamped);
      }
      if (message.enabled === false) {
        setAutoCompactHudStatus("", 0);
      }
      break;
    }
    case "badge-corner": {
      if (!["top-start", "top-end", "bottom-start", "bottom-end"].includes(message.corner)) break;
      badgeCorner = message.corner;
      plugin.storage.set("badgeCorner", badgeCorner);
      break;
    }
    case "activity-visibility": {
      if (typeof message.visible !== "boolean" || message.visible === activityPillsVisible) break;
      activityPillsVisible = message.visible;
      plugin.storage.set("activityPillsVisible", activityPillsVisible);
      break;
    }
    case "at": {
      if (!Number.isFinite(message.x) || !Number.isFinite(message.y)) break;
      position = { x: message.x, y: message.y };
      plugin.storage.set("position", position);
      break;
    }
    case "playing": {
      if (typeof message.state === "string") playing = message.state;
      break;
    }
    case "poke": {
      focusComposer();
      break;
    }
    case "open": {
      if (typeof message.key === "string") {
        raise();
        openThread(message.key);
      }
      break;
    }
    case "stop": {
      if (typeof message.key === "string") void stopThread(message.key);
      break;
    }
    case "dismiss": {
      if (typeof message.key === "string") dismiss(message.key);
      break;
    }
    case "ask": {
      if (typeof message.text === "string" && message.text.length > 0) {
        const destination = surface;
        const respond = (ok) => {
          if (typeof message.requestId !== "string" || destination === null || destination !== surface) return;
          destination.send({ t: "reply-result", key: message.key, requestId: message.requestId, ok });
        };
        void askThread(message.key, message.text).then((ok) => respond(ok === true), () => respond(false));
      }
      break;
    }
  }
}

/** The stylesheets are injected as the plugin starts, which may be before the
 *  document is parsed. The desktop half is handed their text, so it waits. */
const whenReady = () =>
  document.readyState === "loading"
    ? new Promise((resolve) =>
        document.addEventListener("DOMContentLoaded", () => resolve(), { once: true })
      )
    : Promise.resolve();

let activityTimer;
let activityObserver;
let activityMountObserver;
let activityRoots = [];
let activityRootsDirty = true;
let activityStore = null;
let activityManager = null;
let storeSubscription;
const providerSubscriptions = new Map();
const ACTIVITY_ROOTS = `${ROW_LIST}, ${VIEW}, ${COMPOSER}, [data-testid="running-items-panel"], [data-testid="browser-agent-cursor"]`;

function releaseActivitySubscription(subscription) {
  try {
    if (typeof subscription === "function") subscription();
    else if (typeof subscription?.dispose === "function") subscription.dispose();
    else subscription?.unsubscribe?.();
  } catch {}
}

function scheduleActivity() {
  if (surface === null || activityTimer !== undefined) return;
  // Throttle a burst, without restarting the timer on every streamed token.
  activityTimer = setTimeout(() => {
    activityTimer = undefined;
    poll();
  }, ACTIVITY_COALESCE_MS);
}

function subscribeActivity(source, method, listener = scheduleActivity) {
  try { return source?.[method]?.(listener); }
  catch { return undefined; }
}

function syncActivitySources() {
  const store = findHostStore() ?? activityStore;
  if (store !== activityStore) {
    releaseActivitySubscription(storeSubscription);
    activityStore = store;
    const readStore = () => { try { return store?.getState?.(); } catch { return undefined; } };
    let previous = readStore();
    storeSubscription = subscribeActivity(store, "subscribe", () => {
      const next = readStore();
      const changed = next?.trajectorySummaries !== previous?.trajectorySummaries ||
        next?.conversation !== previous?.conversation;
      previous = next;
      if (changed) scheduleActivity();
    });
  }
  const manager = findAgentStatesManager() ?? activityManager;
  // Manager.subscribe(id) acquires a conversation; it is not an event API.
  // Observe existing providers without keeping hidden conversations loaded.
  activityManager = manager;
  const providers = new Set();
  try {
    for (const record of manager?.getAgentStates?.()?.values?.() ?? []) {
      const provider = record?.provider;
      if (typeof provider?.onDidChange === "function") providers.add(provider);
    }
  } catch {}
  for (const [provider, subscription] of providerSubscriptions) {
    if (providers.has(provider)) continue;
    releaseActivitySubscription(subscription);
    providerSubscriptions.delete(provider);
  }
  for (const provider of providers) {
    if (!providerSubscriptions.has(provider)) {
      providerSubscriptions.set(provider, subscribeActivity(provider, "onDidChange"));
    }
  }

  if (typeof MutationObserver !== "function" || !document.body) return;
  // Streamed text changes activity, but not where its observers are attached.
  // Rediscover roots only when their membership or DOM connection changes.
  if (!activityRootsDirty && activityRoots.every(root => root.isConnected)) return;
  activityRootsDirty = false;
  const candidates = [...document.querySelectorAll(ACTIVITY_ROOTS)];
  if (!document.querySelector(ROW_LIST)) {
    for (const row of document.querySelectorAll(ROW)) if (row.parentElement) candidates.push(row.parentElement);
  }
  const roots = [...new Set(candidates)].filter(root => !candidates.some(other => other !== root && other.contains(root)));
  if (roots.length !== activityRoots.length || roots.some((root, index) => root !== activityRoots[index])) {
    activityRoots = roots;
    activityObserver ??= new MutationObserver(changes => {
      // Typeahead options describe a draft, not the agent's current activity.
      // Opening/closing the menu still reaches its composer observer, as do
      // Stop controls, response text, and any other change in the same batch.
      if (changes.every(change => {
        const target = change.target.nodeType === 1 ? change.target : change.target.parentElement;
        return target?.closest("[data-mention-menu]");
      })) return;
      if (changes.some(change => change.type === "attributes" && change.attributeName === "data-testid" && activityRoots.includes(change.target))) activityRootsDirty = true;
      scheduleActivity();
    });
    activityObserver.disconnect();
    for (const root of roots) activityObserver.observe(root, {
      subtree: true, childList: true, characterData: true, attributes: true,
      attributeFilter: ["data-testid", "data-cascade-id", "data-selected", "aria-label", "class", "hidden"]
    });
  }
  if (!activityMountObserver) {
    // Only discover mounted/replaced activity roots here. Text and sprite-frame
    // mutations elsewhere in the app never schedule a scan of conversation history.
    activityMountObserver = new MutationObserver(changes => {
      if (activityRoots.some(root => !root.isConnected) || changes.some(change => {
        if (activityRoots.some(root => root.contains(change.target))) return false;
        if (change.type === "attributes") return change.target.matches(`${ACTIVITY_ROOTS}, ${ROW}`);
        return [...change.addedNodes, ...change.removedNodes].some(node => node instanceof Element &&
          (node.matches(`${ACTIVITY_ROOTS}, ${ROW}`) || node.querySelector(`${ACTIVITY_ROOTS}, ${ROW}`)));
      })) {
        activityRootsDirty = true;
        scheduleActivity();
      }
    });
    activityMountObserver.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ["data-testid"] });
  }
}

function stopActivitySources() {
  clearTimeout(activityTimer);
  activityTimer = undefined;
  activityObserver?.disconnect();
  activityMountObserver?.disconnect();
  activityObserver = activityMountObserver = undefined;
  activityRoots = [];
  activityRootsDirty = true;
  releaseActivitySubscription(storeSubscription);
  storeSubscription = undefined;
  activityStore = activityManager = null;
  for (const subscription of providerSubscriptions.values()) releaseActivitySubscription(subscription);
  providerSubscriptions.clear();
}

function stop() {
  stopActivitySources();
  const live = surface;
  surface = null;
  if (live !== null) live.close();
}

async function start() {
  const mine = ++generation;
  stop();
  if (pluginDisposed || !shown) return;
  trouble = "";
  await whenReady();
  if (pluginDisposed || mine !== generation) return;

  if (settings.activity !== false) wake();

  const snapshot = activityOf();
  activity = snapshot.entries;
  working = snapshot.working;
  signature = signatureOf(activity, working);

  await refreshTelemetry(false);
  if (pluginDisposed || mine !== generation) return;

  const data = {
    config: configOf(),
    entries: activity,
    working,
    telemetry: latestTelemetry,
    at: position,
    activityPillsVisible,
    badgeCorner
  };

  const wantsDesktop = settings.home === "desktop";
  const next =
    !wantsDesktop
      ? windowSurface(data)
      : ((await desktopSurface(data)) ?? windowSurface(data));

  if (pluginDisposed || mine !== generation) {
    next.close();
    return;
  }

  surface = next;
  telemetrySig = "";
  poll();
  void refreshTelemetry(true);
  plugin.log.info(`ready: ${next.where}, ${settings.size} px, ${activity.length} in the tray`);

  // Ci() hands back `nextNotificationExpiresAtMs`, the earliest expiry in the
  // list (native-page 1421), and the page sets a `Math.max(0, that - now)` timer
  // on it (3351) rather than waiting for something else to happen. The greeting is
  // the only entry here with an expiry, so this is that timer: without it the pet
  // would keep waving for as much as two seconds past its welcome.
  if (greeting !== null) {
    const timer = setTimeout(poll, Math.max(0, greeting.expiresAtMs - Date.now()) + 1);
    plugin.onDispose(() => clearTimeout(timer));
  }
}

/**
 * `start()` is asynchronous and nothing waits for it, so this is where its
 * failures are caught. A plugin that starts and then quietly does nothing is the
 * worst way to fail: the panel and the log both need to be able to say why.
 */
function begin() {
  void start().catch((error) => {
    trouble = error?.message ?? String(error);
    plugin.log.error(`could not start: ${trouble}`);
  });
}

function poll() {
  if (libraryPage && !libraryCreating && (!libraryPage.isConnected || location.href !== libraryHref)) closePetLibrary();
  if (surface === null) return;
  syncActivitySources();
  const next = activityOf();
  const nextSignature = signatureOf(next.entries, next.working);
  if (nextSignature === signature) return;

  activity = next.entries;
  working = next.working;
  signature = nextSignature;
  surface.send({ t: "activity", entries: activity, working });
  void refreshTelemetry(true);
}

/* ── The toggle ────────────────────────────────────────────────────────────
 *
 * Sending the pet away and calling it back is a one-click thing, so it is a
 * button in the title bar rather than another row in the panel. It is not the
 * same as switching the plugin off: the plugin keeps reading the sidebar and
 * keeps the button, so there is something left to click to get the pet back.
 *
 * A paw, drawn on Antigravity's own 0 -960 960 960 icon box: four toes of
 * radius 100 above a 520 x 380 pad. Material Symbols has no paw in the set the
 * host bundles, and this is the same box and the same solid fill, so it sits
 * beside the host's icons without looking imported.
 */
const TOE = "q-42 0-71-29t-29-71q0-42 29-71t71-29q42 0 71 29t29 71q0 42-29 71t-71 29Z";
const PAW = `M180-475${TOE}M360-635${TOE}M600-635${TOE}M780-475${TOE}M220-250a260 190 0 1 0 520 0a260 190 0 1 0-520 0Z`;

/** The title-bar toggle stays registered while the host mounts or rebuilds it. */
let toggle = null;

function setShown(next) {
  if (next === shown) return;
  shown = next;
  plugin.storage.set("shown", shown);
  toggle?.setActive(shown);
  const visibility = libraryRoot?.querySelector('[data-pet-library-focus="visibility"]');
  if (visibility) {
    visibility.querySelector("span").textContent = shown ? "Ẩn thú cưng" : "Hiện thú cưng";
    visibility.setAttribute("aria-pressed", String(shown));
  }
  if (shown) begin();
  else { generation++; stop(); }
}

function placeToggle() {
  try {
    toggle = plugin.ui.button({
      area: "titleBar",
      label: "Thú cưng",
      icon: PAW,
      tooltip: "Hiện hoặc ẩn thú cưng AMD+",
      onClick: () => setShown(!shown)
    });
    toggle.setActive(shown);
    plugin.onDispose(() => toggle?.remove());
  } catch (error) {
    toggle = null;
    plugin.log.warn(`no toggle button: ${error?.message ?? error}`);
  }
}

placeToggle();

libraryButtonHandle = plugin.ui.button({
  area: "sidebar",
  label: "Thú cưng",
  icon: PAW,
  tooltip: "Chọn hoặc tạo thú cưng đồng hành",
  onClick: () => { if (libraryPage) closePetLibrary(); else openPetLibrary(); }
});
plugin.onDispose(() => libraryButtonHandle.remove());

const poller = setInterval(poll, POLL_INTERVAL_MS);
// Live data arrives through plugin.telemetry.onChanged right away; this is only a fallback.
const TELEMETRY_FALLBACK_POLL_MS = 3000;
const telemetryPoller = setInterval(() => { void refreshTelemetry(true); }, TELEMETRY_FALLBACK_POLL_MS);
plugin.onDispose(() => clearInterval(poller));
plugin.onDispose(() => clearInterval(telemetryPoller));
if (plugin.telemetry?.onChanged) {
  plugin.onDispose(plugin.telemetry.onChanged(() => { void refreshTelemetry(true); }));
}
plugin.onDispose(() => {
  pluginDisposed = true;
  generation++;
  try { closePetLibrary(); } catch {}
  stop();
  try { void plugin.overlay?.close?.(); } catch {}
});

plugin.onDispose(
  plugin.settings.onChange((key) => {
    if (key === "sheet" && settings.sheet) {
      selectedPet = null;
      selectedPetId = "rocky";
      plugin.storage.set("selectedPet", "rocky");
    }
    // Moving house means a new surface; everything else the live one can be told.
    if (key === "home") {
      begin();
      return;
    }

    // Forget what was last sent, so turning the tray back on refills it.
    signature = "";
    surface?.send({ t: "config", config: configOf() });
    poll();
  })
);

if (plugin.pets) {
  plugin.onDispose(plugin.pets.onChanged(() => { void refreshPetLibrary(); }));
}

// Preload the user's saved custom pet spritesheet BEFORE calling begin() so the overlay
// never flashes default Rocky on Antigravity launch!
(async () => {
  const customId =
    !settings.sheet && typeof selectedPetId === "string" && selectedPetId.startsWith("custom:")
      ? selectedPetId.slice(7)
      : null;
  if (customId && plugin.pets && typeof plugin.pets.load === "function") {
    try {
      const loaded = await plugin.pets.load(customId);
      if (pluginDisposed) return;
      if (loaded && loaded.spritesheetDataUrl) {
        selectedPet = loaded;
      }
    } catch {
      // Custom pet missing or unreadable — fall back cleanly to default
    }
  }
  if (pluginDisposed) return;
  begin();
  if (plugin.pets) {
    void refreshPetLibrary();
  }
})();

/* ── The status row ────────────────────────────────────────────────────────*/

const DOING = {
  idle: "đang nghỉ",
  running: "đang làm việc",
  waiting: "đang chờ bạn",
  review: "đã sẵn sàng",
  failed: "gặp sự cố",
  waving: "đang vẫy tay",
  jumping: "đang nhảy",
  "running-left": "đang chạy",
  "running-right": "đang chạy"
};

const LABELS = {
  running: "đang chạy",
  waiting: "chờ phản hồi",
  failed: "gặp lỗi",
  review: "sẵn sàng",
  idle: "đang nghỉ"
};

function describeStatus() {
  if (!shown) return "Đang ẩn. Nhấn biểu tượng bàn chân trên thanh tiêu đề để gọi lại.";
  if (surface === null) return trouble === "" ? "Đang khởi động…" : `Chưa hiển thị: ${trouble}`;

  const where =
    surface.where === "desktop"
      ? "Trên màn hình máy tính"
      : settings.home === "desktop"
        ? `Trong cửa sổ Antigravity (${trouble || "không mở được lớp phủ"})`
        : "Trong cửa sổ Antigravity";

  const spot = position === null ? "" : ` tại (${Math.round(position.x)}, ${Math.round(position.y)})`;
  const held = settings.force === "auto" ? "" : ", đang khóa hoạt ảnh";
  const threads = activity.filter((entry) => entry.status !== "greeting");
  const reporting =
    settings.activity === false
      ? "đã ẩn thẻ thông báo"
      : threads.length === 0
        ? "chưa có luồng mới"
        : `${threads.length} luồng, ${LABELS[threads[0].status] ?? threads[0].status}`;

  return `${where}${spot} — ${DOING[playing] ?? playing}${held}, ${reporting}.`;
}
