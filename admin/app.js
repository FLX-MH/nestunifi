"use strict";
const el = id => document.getElementById(id);
const make = (tag, text, cls) => {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (cls) node.className = cls;
  return node;
};
function message(id, value = "", error = false) {
  const node = el(id);
  node.textContent = value;
  node.classList.toggle("error", error);
}
async function api(action, data = {}) {
  const r = await fetch("/api/" + action, {method: "POST", headers: {"Content-Type": "application/json", "X-NestUnifi": "1"}, body: JSON.stringify(data)});
  const json = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(json.error || "NestUnifi is unreachable.");
  return json;
}
function button(title, fn) {
  const b = make("button", title, "text-btn");
  b.type = "button";
  b.addEventListener("click", fn);
  return b;
}
const kinds = {
  CAMERA: ["Camera", "Cameras", "video-camera"],
  DOORBELL: ["Doorbell", "Doorbells", "bell"],
  DISPLAY: ["Nest Hub", "Nest Hubs", "monitor"],
  MIX: ["Combined View", "Combined Views", "squares-four"]
};
function icon(name) {
  const img = make("img");
  img.src = "/assets/" + name + ".svg";
  img.alt = "";
  return img;
}
let devices = [], filter = "", stills = 0;
// The time of a camera's latest motion, short when it was today.
function when(stamp) {
  const at = new Date(stamp);
  return at.toDateString() === new Date().toDateString()
    ? at.toLocaleTimeString("en-US", {hour: "2-digit", minute: "2-digit"})
    : at.toLocaleString("en-US", {day: "numeric", month: "short", hour: "2-digit", minute: "2-digit"});
}
function motionText(motion) {
  return !motion ? "" : motion.active ? "Motion now" : motion.last ? "Motion " + when(motion.last) : "";
}
function renderDevices() {
  const list = el("devices"), withStills = devices.some(c => c.still && c.live);
  list.replaceChildren();
  for (const cam of devices.filter(c => !filter || c.kind === filter)) {
    const row = make("article", undefined, "device");
    row.dataset.kind = cam.kind;
    const [type,, symbol] = kinds[cam.kind] || kinds.CAMERA;
    const head = make("div", undefined, "device-title");
    const badge = make("span", undefined, "kind-icon");
    badge.append(icon(symbol));
    const title = make("div");
    title.append(make("h3", cam.name), make("p", [cam.parts ? cam.parts.join(" + ") : cam.model || type, cam.ip, motionText(cam.motion)].filter(Boolean).join(" · ")));
    head.append(badge, title);
    const open = button("", () => watch(cam));
    open.className = "stream-link";
    open.setAttribute("aria-label", "Live view of " + cam.name);
    const footer = make("div", undefined, "device-footer");
    const liveStatus = cam.paused ? "Paused" : cam.live === null ? "Video status unknown" : cam.live ? "Live video available" : "No source video";
    const status = make("span", liveStatus, "status" + (cam.live ? " online" : ""));
    status.title = cam.online ? "ONVIF online" : "ONVIF offline";
    const play = make("span", undefined, "play-hint");
    play.append(icon("play"), document.createTextNode("Watch"));
    const setup = button("", () => settings(cam));
    setup.title = "Settings for " + cam.name;
    setup.setAttribute("aria-label", setup.title);
    setup.className = "icon-button setup";
    setup.append(icon("gear-six"));
    footer.append(status, play);
    if (cam.live && !cam.paused) {
      const share = button("", () => castTo(cam));
      share.title = "Cast " + cam.name + " to a display";
      share.setAttribute("aria-label", share.title);
      share.className = "icon-button setup";
      share.append(icon("screencast"));
      footer.append(share);
    }
    footer.append(setup);
    row.append(open, head, footer);
    if (withStills) {
      // The camera's latest image. A camera without one gets the empty frame, so every card is as tall.
      // A mix shows the images of its cameras, in the places they have in its picture.
      const frame = make("div", undefined, "still"), parts = cam.parts ? cam.parts.map(name => devices.find(c => c.name === name)) : [cam];
      if (cam.parts) frame.classList.add("tiles");
      for (const part of cam.live ? parts : []) {
        const still = make("img");
        still.alt = "";
        still.loading = "lazy";
        still.onerror = () => { still.style.visibility = "hidden"; };
        if (part && part.still && part.live) {
          still.dataset.source = part.still;
          still.src = part.still + "?" + stills;
        }
        frame.append(still);
      }
      row.prepend(frame);
    }
    list.append(row);
  }
  for (const btn of el("filters").children) btn.setAttribute("aria-pressed", String(btn.value === filter));
}
// What Google's answer about the stored link means, and which setup step repairs it.
const linkProblems = {
  revoked: ["Google revoked NestUnifi's access or it expired. Your cameras cannot stream. Link them again in setup step 4. If your Google Cloud app is set to External and still in Testing, choose Publish app first to prevent the link from expiring every 7 days.", "Link again", 3],
  client: ["Google rejected the NestUnifi OAuth app. The OAuth client may have been deleted or its client secret rotated. Enter the credentials again in step 1, then link again in step 4.", "Update OAuth app", 0],
  unreachable: ["NestUnifi could not verify the Google connection. Check this system's internet connection.", "", null]
};
// What the bridge reports about Google's event subscription. Connecting Google Cloud again repairs each of them.
const eventProblems = {
  denied: ["Google denied NestUnifi access to the event subscription. Protect cannot receive motion or doorbell events. Reconnect Google Cloud in setup step 2.", "Reconnect", 1],
  missing: ["The event subscription no longer exists in your Google Cloud project. Protect cannot receive motion or doorbell events. Reconnect Google Cloud in setup step 2 to recreate the subscription.", "Reconnect", 1],
  key: ["Google no longer accepts the NestUnifi key for the event subscription. Protect cannot receive motion or doorbell events. Reconnect Google Cloud in setup step 2 to obtain a new key.", "Reconnect", 1]
};
// The one thing that most needs attention: a broken link first, then one that is about to end, then missing events.
function attention({google, link_expires, events}) {
  if (linkProblems[google]) return linkProblems[google];
  if (link_expires * 1000 > Date.now()) return ["The Google connection expires on " + when(link_expires * 1000) + " because the OAuth app is still set to Testing in Google Cloud. In Audience, choose Publish app, then link again in step 4.", "Go to step 1", 0];
  return eventProblems[events];
}
let repairStep = null;
function render(state) {
  const {cameras, bridge, version, update} = state;
  el("update").hidden = !update;
  el("update").textContent = update ? "Version " + update + " is available. Run sh install.sh again on this system to update. Your settings will be preserved." : "";
  const problem = attention(state);
  el("health").hidden = !problem;
  if (problem) {
    [el("healthText").textContent, el("healthFix").textContent, repairStep] = problem;
    el("healthFix").hidden = repairStep === null;
  }
  devices = cameras;
  stills = Date.now();  // A new number makes the browser fetch every still again.
  if (!devices.some(c => c.kind === filter)) filter = "";
  const filters = el("filters");
  filters.replaceChildren();
  for (const value of ["", ...Object.keys(kinds)]) {
    const count = devices.filter(c => !value || c.kind === value).length;
    if (!count && value) continue;
    const btn = button(value ? kinds[value][1] : "All", () => { filter = value; renderDevices(); });
    btn.value = value;
    btn.append(make("span", String(count)));
    filters.append(btn);
  }
  renderDevices();
  message("summary", cameras.length + " devices");
  message("endpoints", cameras.filter(c => c.online).length + " ONVIF online" + (version && version !== "dev" ? " · version " + version : ""));
  message("bridge", bridge ? "Bridge running" : "Bridge stopped");
  el("bridge").classList.toggle("active", bridge);
  el("overviewStatus").hidden = el("bridge").hidden = false;
}
// The stills follow the cameras while the overview is in sight. A camera makes a new one at most every ten seconds.
setInterval(() => {
  if (document.hidden || el("overview").hidden || el("modal").open) return;
  const moment = Date.now();  // One for all, so a camera that is also in a mix is fetched once.
  for (const still of document.querySelectorAll(".still img[data-source]")) {
    const next = new Image();
    next.onload = () => { still.src = next.src; still.style.visibility = ""; };
    next.src = still.dataset.source + "?" + moment;
  }
}, 15000);
async function refresh() {
  el("refresh").disabled = true;
  try { render(await api("list")); } finally { el("refresh").disabled = false; }
}
let submitAction;
let modalEpoch = 0;
let player = null, video = null, startupTimer;
function stopPlayback() {
  clearTimeout(startupTimer);
  if (player) { player.destroy(); player = null; }
  if (video) {
    video.onplaying = video.onerror = video.onwaiting = null;
    video.pause(); video.removeAttribute("src"); video.load(); video = null;
  }
}
function modal(title) {
  modalEpoch++;
  stopPlayback();
  el("modal").classList.remove("viewer");
  el("cancel").hidden = false;
  el("modalTitle").textContent = title;
  el("fields").replaceChildren();
  message("modalMessage");
  submitAction = null;
  el("submit").hidden = true;
  el("submit").classList.remove("danger");
  el("submit").disabled = el("close").disabled = el("cancel").disabled = false;
  if (!el("modal").open) el("modal").showModal();
  return modalEpoch;
}
function inputName(value) {
  const label = make("label", "ONVIF name");
  label.htmlFor = "cameraName";
  const input = make("input");
  input.id = "cameraName";
  input.maxLength = 48;
  input.required = true;
  input.value = value;
  // The same rule as the server's, told at the field itself.
  input.oninput = () => input.setCustomValidity(/^(?=.*[\p{L}\p{N}])[\p{L}\p{N} '()._-]+$/u.test(input.value.trim()) ? "" : "Use letters, numbers, spaces, or these characters: - ' ( ) . _");
  el("fields").append(label, input);
  return input;
}
function onSubmit(title, fn) {
  el("submit").textContent = title;
  el("submit").hidden = false;
  submitAction = fn;
}
// Showing what the viewer shows on a cast device: a TV with Google TV, a Chromecast or a Nest Hub.
function castRow(cam) {
  const row = make("div", undefined, "cast"), note = make("p", undefined, "message"), choice = make("select");
  note.setAttribute("role", "status");
  choice.setAttribute("aria-label", "Cast device");
  const say = (text, error = false) => { note.textContent = text; note.classList.toggle("error", error); };
  const act = (text, done, fn) => async () => {
    const buttons = row.querySelectorAll("button");
    buttons.forEach(b => b.disabled = true);
    say(text);
    try { await fn(); say(done()); } catch (e) { say(e.message, true); }
    buttons.forEach(b => b.disabled = false);
  };
  const chosen = () => choice.selectedOptions[0].textContent;
  const start = button("Cast", act("Casting…", () => "Playing on " + chosen() + ". Playback is delayed by a few seconds.",
    () => api("cast", {...(cam.trial ? {ids: cam.trial} : {id: cam.id}), address: choice.value})));
  const stop = button("Stop", act("Stopping…", () => "Stopped on " + chosen() + ".", () => api("caststop", {address: choice.value})));
  const search = button("Cast to…", act("Finding cast devices…", () => choice.options.length ? "" : "No cast device with a screen was found.", async () => {
    const {devices: found} = await api("castlist");
    choice.replaceChildren(...found.map(device => {
      const option = make("option", device.name);
      option.value = device.address;
      return option;
    }));
    if (found.length) row.replaceChildren(choice, start, stop, note);
  }));
  for (const b of [search, start, stop]) b.className = "quiet";
  row.append(search, note);
  return row;
}
function castTo(cam) {
  modal("Cast " + cam.name);
  const row = castRow(cam);
  el("fields").append(row);
  row.querySelector("button").click();  // Look for the devices right away.
}
async function watch(cam, reconnect = true) {
  const epoch = modal(cam.name);
  el("modal").classList.add("viewer");
  el("cancel").hidden = true;
  const media = make("video");
  video = media;
  media.controls = media.autoplay = media.playsInline = true;
  const sound = cam.trial || cam.parts;  // A mix carries the sound of its cameras.
  media.muted = !sound;
  media.setAttribute("aria-label", "Live view of " + cam.name);
  const retry = button("Try again", () => watch(cam));
  retry.className = "quiet retry";
  retry.hidden = true;
  el("fields").append(media, retry);
  function failed(text) {
    if (epoch !== modalEpoch || video !== media) return;
    stopPlayback();
    media.hidden = true;
    retry.hidden = false;
    message("modalMessage", text || (sound ? "The combined stream stopped." : "The bridge is not receiving video from " + cam.name + ". Check this device's live view in Google Home."), true);
  }
  function interrupted() {
    if (epoch !== modalEpoch || video !== media) return;
    if (!reconnect) {
      failed("The video stream was interrupted. Try reconnecting.");
      return;
    }
    stopPlayback();
    message("modalMessage", "The video stream was interrupted. Reconnecting…");
    startupTimer = setTimeout(() => {
      if (epoch === modalEpoch && el("modal").open) watch(cam, false);
    }, 1200);
  }
  media.onplaying = () => {
    clearTimeout(startupTimer);
    message("modalMessage", "Live video · " + media.videoWidth + " × " + media.videoHeight);
  };
  media.onwaiting = () => {
    message("modalMessage", "Waiting for video…");
    clearTimeout(startupTimer);
    startupTimer = setTimeout(interrupted, 45000);
  };
  media.onerror = interrupted;
  message("modalMessage", sound ? "Combining cameras. This takes a few seconds…" : "Connecting to " + cam.name + "…");
  startupTimer = setTimeout(interrupted, 60000);
  try {
    const {url, silent = []} = await (cam.trial ? api("mix", {ids: cam.trial}) : api("view", {id: cam.id}));
    if (epoch !== modalEpoch || video !== media) return;
    clearTimeout(startupTimer);
    startupTimer = setTimeout(interrupted, 45000);
    if (silent.length) el("fields").append(make("p", "No audio from " + silent.join(", ") + "."));
    if (cam.trial) el("fields").append(castRow(cam));  // A mix being tried out has no card to cast from.
    if (window.Hls && Hls.isSupported()) {
      player = new Hls({enableWorker: false, lowLatencyMode: false});
      player.on(Hls.Events.ERROR, (_, data) => {
        if (data.details === Hls.ErrorDetails.MANIFEST_LOAD_ERROR && data.response?.code === 404) failed();
        else if (data.fatal) interrupted();
      });
      player.loadSource(url);
      player.attachMedia(media);
      // A browser may refuse to start a video with sound on its own. Then it starts silent, with the sound one click away.
      if (sound) media.play().catch(() => { media.muted = true; media.play().catch(() => {}); });
    } else if (media.canPlayType("application/vnd.apple.mpegurl")) {
      media.src = url;
    } else {
      failed("This browser does not support the video player. Open the camera in Safari, Chrome, Edge, or Firefox.");
    }
  } catch (e) { failed(e.message); }
}
function settings(cam) {
  modal(cam.name);
  if (cam.parts) el("fields").append(make("p", "Combined from " + cam.parts.join(", ") + ". NestUnifi combines the video while someone is watching or a recorder is recording. The combined view does not report motion."));
  if (cam.paused) el("fields").append(make("p", cam.parts ? "This combined view is paused and unavailable on your network." : "This camera is paused and unavailable on your network. NestUnifi does not request its video from Google while it is paused."));
  if (cam.since) el("fields").append(make("p", "Streaming since " + when(cam.since * 1000) + (cam.drops ? " · " + cam.drops + (cam.drops === 1 ? " interruption" : " interruptions") + " since NestUnifi started." : " without interruption.")));
  if (cam.motion) el("fields").append(make("p", cam.motion.viewers && cam.motion.listeners ? "A recorder is receiving video and listening for motion events."
    : cam.motion.viewers ? "A recorder is receiving video but is not listening for motion events."
    : cam.motion.listeners ? "A recorder is listening for motion events but is not currently receiving video."
    : "No recorder is receiving video or listening for motion events. UniFi Protect does both once you adopt the camera."));
  // Without Pub/Sub events the camera reports no motion at all.
  if (cam.motion) el("fields").append(make("p", cam.motion.active ? "Motion detected now."
    : cam.motion.last ? "Last motion: " + when(cam.motion.last) + "."
    : "No motion events have arrived since this virtual camera started. If Google Home shows motion, verify in setup step 3 that the Pub/Sub topic is configured in your Device Access project."));
  for (const [title, symbol, action] of [["Rename", "pencil-simple", rename], ["Change password", "key", rotate],
      ...(cam.paused ? [["Resume", "play", pause]] : [["Test stream", "waveform", test],
        ...(cam.motion ? [["Send test motion", "broadcast", motionTest]] : []), ["Pause", "pause", pause]]),
      ["Remove", "x", removeCamera]]) {
    const btn = button(title, () => action(cam));
    btn.className = "action-option";
    btn.prepend(icon(symbol));
    el("fields").append(btn);
  }
}
function passwordFields(target = el("fields")) {
  const fields = [];
  for (const [id, title] of [["camPassword", "New camera password"], ["confirmPassword", "Confirm password"]]) {
    const label = make("label", title), field = make("input");
    field.type = "password";
    field.autocomplete = "new-password";
    field.id = label.htmlFor = id;
    field.required = true;
    field.minLength = 8;
    field.maxLength = 64;
    fields.push(field);
    target.append(label, field);
  }
  const allowed = /^[A-Za-z0-9!$()*+.;<=>\[\]^_{}@#&-]{8,64}$/;
  const validate = () => {
    fields[0].setCustomValidity(!fields[0].value || allowed.test(fields[0].value) ? "" : "Use 8 to 64 characters from the list below.");
    fields[1].setCustomValidity(fields[0].value === fields[1].value ? "" : "The passwords do not match.");
  };
  fields.forEach(f => f.addEventListener("input", validate));
  target.append(make("p", "Use 8 to 64 characters. Valid characters include letters, numbers, and the following punctuation: ! $ ( ) * + . ; < = > [ ] ^ _ - { } @ # &"));
  return fields[0];
}
function rotate(cam) {
  modal("Change password");
  el("fields").append(make("strong", cam.name), make("p", "Username: " + cam.username),
    make("p", "This virtual camera will briefly restart after saving. Enter the new password for this camera in UniFi Protect to restore the connection."));
  const field = passwordFields();
  field.focus();
  onSubmit("Save password", () => api("password", {id: cam.id, password: field.value}));
}
function rename(cam) {
  modal("Rename");
  el("fields").append(make("p", "This name appears in ONVIF discovery. To change the name shown in Protect, edit it in Protect."));
  const field = inputName(cam.name);
  field.select();
  onSubmit("Save", () => api("rename", {id: cam.id, name: field.value, previous: cam.name}));
}
function pause(cam) {
  modal(cam.paused ? "Resume camera" : "Pause camera");
  el("fields").append(make("strong", cam.name));
  if (cam.parts) el("fields").append(make("p", cam.paused
    ? "NestUnifi restores this combined view to the network with the same address and password. Protect will rediscover it automatically."
    : "NestUnifi takes this combined view off the network. It appears offline in Protect until you resume it. The individual cameras keep working."));
  else el("fields").append(make("p", cam.paused
    ? "NestUnifi resumes requesting video from Google and restores this camera to the network with the same address and password. Protect will rediscover it automatically."
    : "NestUnifi stops requesting video from Google and takes this camera off the network. It appears offline in Protect until you resume it. Its name, address, and password are preserved."),
    make("p", "The shared video bridge restarts briefly, interrupting the other cameras for a moment."));
  onSubmit(cam.paused ? "Resume" : "Pause", () => api("pause", {id: cam.id, paused: !cam.paused}));
}
function removeCamera(cam) {
  modal("Remove device");
  el("fields").append(make("strong", cam.name));
  if (cam.parts) el("fields").append(make("p", "NestUnifi stops this combined view and releases its network address. Remove it from UniFi Protect too. The individual cameras keep working."));
  else el("fields").append(
    make("p", "NestUnifi stops this virtual camera and releases its network address. Remove the device from UniFi Protect too. The shared video bridge restarts briefly, interrupting the other cameras for a moment."),
    make("p", "You can add the device again with Add Device. It will use the same network identity. To stop sharing it with NestUnifi, turn it off when linking Google in setup step 4."));
  el("submit").classList.add("danger");
  onSubmit("Remove", () => api("remove", {id: cam.id}));
}
async function test(cam) {
  const epoch = modal("Test stream");
  el("fields").append(make("strong", cam.name));
  message("modalMessage", "Retrieving video packets…");
  try {
    const info = await api("test", {id: cam.id});
    if (epoch !== modalEpoch) return;
    message("modalMessage", info.live ? "Live video received · " + info.width + " × " + info.height + " · " + info.codec.toUpperCase() : "No video packets received. Check the live view in Google Home as well.", !info.live);
    if (info.live && (info.width !== cam.width || info.height !== cam.height)) {
      el("fields").append(make("p", "The ONVIF profile reports " + cam.width + " × " + cam.height + ". Applying the detected resolution updates the profile and briefly restarts this device."));
      onSubmit("Apply detected resolution", () => api("profile", {id: cam.id}));
    }
  } catch (e) { if (epoch === modalEpoch) message("modalMessage", e.message, true); }
}
// Five seconds of motion of our own. It shows whether the recorder hears this camera, apart from Google.
async function motionTest(cam) {
  const epoch = modal("Test motion");
  el("fields").append(make("strong", cam.name), make("p", "NestUnifi generates five seconds of motion for this camera without involving Google. Use this to see whether UniFi Protect receives events from the camera."));
  message("modalMessage", "Sending test motion…");
  try {
    const {delivered} = await api("motiontest", {id: cam.id});
    if (epoch !== modalEpoch) return;
    message("modalMessage", delivered
      ? "The recorder received the test motion. It should now appear on this camera's timeline in Protect. If real motion events are missing, review the Google event subscription in setup steps 2 and 3."
      : "Test motion was sent, but the recorder did not retrieve it within four seconds. Check the Protect timeline in a minute.", !delivered);
  } catch (e) { if (epoch === modalEpoch) message("modalMessage", e.message, true); }
}
async function find() {
  const epoch = modal("Add Google device");
  message("modalMessage", "Retrieving devices from Google…");
  try {
    const {available, configured} = await api("discover");
    if (epoch !== modalEpoch) return;
    if (!available.length) {
      message("modalMessage", "No new devices found. You have " + configured + " devices configured. Share the new devices with NestUnifi through your Google Device Access connection and search again.");
      return;
    }
    message("modalMessage");
    const label = make("label", "Available from Google");
    const select = make("select");
    label.htmlFor = select.id = "googleDevice";
    const types = {DISPLAY: "Display", DOORBELL: "Doorbell", CAMERA: "Camera"};
    for (const d of available) select.add(new Option(d.name + " · " + types[d.type], d.id));
    el("fields").append(label, select);
    const field = inputName(available[0].name);
    const password = passwordFields();
    select.onchange = () => { field.value = available[select.selectedIndex].name; };
    el("fields").append(make("p", "Adding a device briefly restarts the shared video bridge. You can then adopt the device in Protect."));
    onSubmit("Add", () => api("add", {id: select.value, name: field.value, password: password.value}));
  } catch (e) { if (epoch === modalEpoch) message("modalMessage", e.message, true); }
}
el("dialogForm").onsubmit = async e => {
  e.preventDefault();
  if (!submitAction || el("submit").disabled) return;
  el("submit").disabled = el("close").disabled = el("cancel").disabled = true;
  message("modalMessage", "Applying changes…");
  try {
    const result = await submitAction();
    el("modal").close();
    message("notice", result.already ? "This device has already been added."
      : (result.removed ? "Removed · " : result.paused ? "Paused · " : result.paused === false ? "Resumed · " : "Saved · ") + result.name);
    await refresh().catch(err => message("notice", err.message, true));
  } catch (err) { message("modalMessage", err.message, true); }
  finally { el("submit").disabled = el("close").disabled = el("cancel").disabled = false; }
};
el("modal").oncancel = e => { if (el("cancel").disabled) e.preventDefault(); };
el("close").onclick = el("cancel").onclick = () => el("modal").close();
el("modal").onclose = () => { modalEpoch++; stopPlayback(); el("fields").replaceChildren(); submitAction = null; };
window.addEventListener("pagehide", stopPlayback);
el("find").onclick = find;
el("refresh").onclick = () => { message("notice"); refresh().catch(e => message("notice", e.message, true)); };

// Setup wizard. Each step is done when the server says so, so a reload or a second browser continues where it was.
const cloud = "https://console.cloud.google.com/";
let setupState, openStep = null;
function link(text, href) {
  const a = make("a", text);
  a.href = href;
  a.target = "_blank";
  a.rel = "noopener noreferrer";
  return a;
}
function line(...parts) {
  const li = make("li");
  li.append(...parts);
  return li;
}
function copyable(value) {
  const row = make("div", undefined, "copy"), field = make("input");
  const copy = button("Copy", async () => {
    try { await navigator.clipboard.writeText(value); copy.textContent = "Copied"; } catch { field.select(); }
  });
  field.readOnly = true;
  field.value = value;
  field.setAttribute("aria-label", "Value to copy");
  copy.className = "quiet";
  row.append(field, copy);
  return row;
}
function entry(id, title, type = "text") {
  const label = make("label", title), input = make("input");
  input.id = label.htmlFor = id;
  input.type = type;
  input.required = true;
  input.autocomplete = "off";
  input.spellcheck = false;
  return [label, input];
}
function submit(title) {
  const row = make("div", undefined, "actions"), go = make("button", title, "primary");
  row.append(go);
  return row;
}
async function act(form, text, fn) {
  const note = form.querySelector(".message"), controls = [...form.elements];
  controls.forEach(c => { c.disabled = true; });
  note.classList.remove("error");
  note.textContent = text;
  try {
    await fn(note);
    if (note.textContent === text) note.textContent = "";
  } catch (e) {
    note.textContent = e.message;
    note.classList.add("error");
  } finally { controls.forEach(c => { c.disabled = false; }); }
}
function advance(state) {
  setupState = state;
  openStep = null;
  renderSetup();
}
function returned(text) {
  try {
    const query = new URL(text.trim()).searchParams;
    if (query.get("code")) return {code: query.get("code"), state: query.get("state") || undefined};
  } catch {}
  return {code: text.trim()};
}
function stepClient(s, form) {
  const [idLabel, id] = entry("clientId", "Client ID"), [secretLabel, secret] = entry("clientSecret", "Client secret", "password");
  id.value = s.client_id;
  const list = make("ol");
  list.append(
    line("Create a project in ", link("Google Cloud", cloud + "projectcreate"), ". Use the personal Google account that owns your Nest cameras. Google Workspace accounts are unsupported."),
    line("Open ", link("Branding", cloud + "auth/branding"), " and choose Get started. Enter an app name, such as NestUnifi, and your email address. Choose Personal under Audience and finish. Leave the logo and domains blank."),
    line("If Google does not offer Personal, choose External, then open ", link("Audience", cloud + "auth/audience"), " and choose Publish app to set the status to In production. While in Testing, the link expires every 7 days."),
    line("Open ", link("Clients", cloud + "auth/clients"), ", then choose Create client and Web application. Add this address to Authorized redirect URIs:", copyable(s.register)),
    line("Choose Create and enter the Client ID and Client secret below."));
  form.onsubmit = e => {
    e.preventDefault();
    act(form, "Saving…", async () => advance(await api("client", {client_id: id.value, client_secret: secret.value})));
  };
  return [make("p", "For each link, make sure your new project is selected at the top of Google Cloud."), list, idLabel, id, secretLabel, secret, submit("Save and continue")];
}
function stepConsent(s, form, kind) {
  const first = kind === "cloud";
  const [label, address] = entry(kind + "Address", "Address of the page Google redirected you to");
  const begin = submit(first ? "Connect to Google" : "Link cameras"), paste = make("div"), open = link("Open Google in a new tab", "");
  open.className = "primary";
  address.required = false;
  paste.hidden = true;
  paste.append(open, make("p", "Google redirects you after you grant access. Copy the full URL from that page's address bar and paste it below."), label, address, submit("Continue"));
  form.onsubmit = e => {
    e.preventDefault();
    if (paste.hidden) act(form, "Opening Google…", async () => {
      const {url} = await api("consent", {kind});
      if (!s.manual) {
        location.assign(url);
        return new Promise(() => {});
      }
      open.href = url;
      begin.hidden = true;
      paste.hidden = false;
      address.required = true;
    });
    else act(form, first ? "Setting up Google Cloud. This takes about a minute…" : "Finishing setup…",
      async () => advance(await api("code", returned(address.value))));
  };
  return [make("p", first
    ? "NestUnifi enables the required APIs and creates an event subscription for motion and doorbell events. Google asks for one-time access to your Cloud project. NestUnifi uses that access only for this step and does not keep it."
    : "Select your home in Google and enable the cameras and doorbells you want to use."),
    make("p", "If you chose External in step 1, Google may say the app is unverified. For the app you created, choose Advanced and then Go to NestUnifi (unsafe)."), begin, paste];
}
function stepProject(s, form) {
  const [label, project] = entry("accessProject", "Project ID");
  project.value = s.project;
  const list = make("ol");
  list.append(
    line("Open the ", link("Device Access Console", "https://console.nest.google.com/device-access"), ", accept the terms, and pay the one-time US$5 registration fee."),
    line("Choose Create project and name it. Enter this value under OAuth client ID:", copyable(s.client_id)),
    s.topic ? line("Choose Enable events and create the project. Open the project, choose Enable events with PubSub topic under Pub/Sub topic, and enter this value:", copyable(s.topic))
      : line("Create the project."),
    line("Enter the Project ID below."));
  form.onsubmit = e => {
    e.preventDefault();
    act(form, "Saving…", async () => advance(await api("project", {project: project.value})));
  };
  return [list, label, project, submit("Save and continue")];
}
function stepCameras(s, form) {
  const box = make("div"), rows = [];
  // Runs once the step is on the page. A failure from the previous attempt stays visible while the list loads.
  queueMicrotask(async () => {
    const status = form.querySelector(".message"), failure = status.textContent;
    if (!failure) status.textContent = "Retrieving devices from Google…";
    try {
      await list();
      if (!failure) status.textContent = "";
    } catch (e) {
      status.textContent = e.message;
      status.classList.add("error");
    }
  });
  async function list() {
    const {available} = await api("discover");
    if (!available.length) throw new Error(s.cameras ? "All shared devices have already been added." : "Google is not sharing any cameras with NestUnifi yet. Reopen step 4 and enable your cameras.");
    // Google gives unnamed devices the same label, and two cameras cannot share a name.
    const taken = new Set(devices.map(d => d.name.toLowerCase()));
    for (const device of available) {
      const row = make("div", undefined, "pick"), check = make("input"), name = make("input");
      let label = device.name;
      for (let n = 2; taken.has(label.toLowerCase()); n++) label = device.name + " " + n;
      taken.add(label.toLowerCase());
      check.type = "checkbox";
      check.checked = true;
      check.setAttribute("aria-label", "Add " + device.name);
      name.value = label;
      name.maxLength = 48;
      name.setAttribute("aria-label", "ONVIF name for " + device.name);
      row.append(check, name);
      rows.push({id: device.id, check, name});
      box.append(row);
    }
    box.append(make("p", "Choose one password for these cameras. UniFi Protect asks for it when you adopt them."));
    const password = passwordFields(box);
    box.append(submit("Add"));
    form.onsubmit = e => {
      e.preventDefault();
      act(form, "Adding…", async note => {
        const chosen = rows.filter(r => r.check.checked);
        if (!chosen.length) throw new Error("Select at least one device.");
        try {
          for (const [i, r] of chosen.entries()) {
            note.textContent = "Adding " + r.name.value + " (" + (i + 1) + " of " + chosen.length + "). This takes about a minute per camera…";
            await api("add", {id: r.id, name: r.name.value, password: password.value});
          }
        } catch (e) {
          // Earlier cameras in this run are already added. Show what is left.
          setupState = await api("setup").catch(() => setupState);
          openStep = 4;
          return renderSetup([e.message, true]);
        }
        await showOverview();
        message("notice", "Cameras added. In UniFi Protect, go to Settings → System and enable Third-Party Cameras. Adopt them with the username " + (devices[0]?.username || "nestunifi") + " and the password you just chose.");
      });
    };
  }
  return [make("p", "Use cameras connected to a constant power source. The bridge streams continuously, so a battery-powered camera will drain quickly."), box];
}
const steps = [
  ["Google Cloud project and OAuth app", s => s.client, stepClient],
  ["Set up Google Cloud automatically", s => s.cloud, (s, form) => stepConsent(s, form, "cloud")],
  ["Device Access project", s => Boolean(s.project), stepProject],
  ["Link cameras", s => s.linked, (s, form) => stepConsent(s, form, "link")],
  ["Add cameras", s => s.cameras > 0, stepCameras]
];
function renderSetup(note) {
  const s = setupState, current = steps.findIndex(([, done]) => !done(s)), open = openStep ?? current;
  el("steps").replaceChildren();
  steps.forEach(([title, done, body], i) => {
    const item = make("li", undefined, "step"), head = button("", () => { openStep = open === i ? -2 : i; renderSetup(); });
    item.dataset.state = done(s) ? "done" : i === current ? "current" : "todo";
    head.className = "step-head";
    head.append(make("span", done(s) ? "✓" : String(i + 1), "step-mark"), make("span", title));
    head.setAttribute("aria-expanded", String(open === i));
    // A later step needs what the earlier ones produce.
    head.disabled = current !== -1 && i > current;
    item.append(head);
    if (open === i) {
      const form = make("form", undefined, "step-body"), status = make("p", note?.[0], "message" + (note?.[1] ? " error" : ""));
      status.setAttribute("role", "status");
      form.append(...body(s, form), status);
      item.append(form);
    }
    el("steps").append(item);
  });
  el("setupClose").hidden = !(s.linked && s.cameras);
  renderBackup(s);
  renderNotify(s);
}
// Messages to a webhook of the owner's own. Built once, so typing survives opening and closing the steps above.
function renderNotify(s) {
  const box = el("notify");
  box.hidden = !(s.linked && s.cameras);
  if (box.hidden || box.firstChild) return;
  const form = make("form"), [label, url] = entry("notifyUrl", "Webhook URL", "url"), note = make("p", undefined, "message");
  url.required = false;
  url.placeholder = "https://";
  note.setAttribute("role", "status");
  const checks = [["chime", "Doorbell ring"], ["person", "Person detected"], ["motion", "Motion"], ["health", "Service problems and updates"]].map(([value, title]) => {
    const row = make("label", undefined, "pick"), check = make("input");
    check.type = "checkbox";
    check.value = value;
    row.append(check, title);
    return row;
  });
  const chosen = () => checks.map(row => row.firstChild).filter(check => check.checked).map(check => check.value);
  const fill = settings => {
    url.value = settings.url;
    for (const row of checks) row.firstChild.checked = row.firstChild.value === "health" ? settings.health : settings.events.includes(row.firstChild.value);
  };
  const save = async () => fill(await api("notify", {url: url.value, events: chosen().filter(v => v !== "health"), health: chosen().includes("health")}));
  const row = submit("Save"), tryOut = button("Save and test", () => {
    if (form.reportValidity()) act(form, "Sending test notification…", async status => { await save(); await api("notifytest"); status.textContent = "Test notification sent."; });
  });
  tryOut.className = "quiet";
  row.prepend(tryOut);
  form.onsubmit = e => {
    e.preventDefault();
    act(form, "Saving…", async status => { await save(); status.textContent = url.value ? "Saved." : "Saved. Notifications are off."; });
  };
  form.append(label, url, ...checks, row, note);
  box.append(make("h2", "Notifications"), make("p", "UniFi Protect receives only motion events from these cameras. To receive doorbell or service notifications, enter a webhook URL, such as one from a Home Assistant automation. NestUnifi sends a JSON message for each event with the fields title, message, event, camera, and time. Leave the address blank to turn notifications off."), form);
  act(form, "Loading settings…", async () => fill(await api("notify")));
}
// A new installation can take over a backup. Any other one can make one.
function renderBackup(s) {
  const box = el("backup"), note = make("p", undefined, "message");
  note.setAttribute("role", "status");
  box.replaceChildren();
  const failed = e => {
    note.textContent = e instanceof SyntaxError ? "This file is not a NestUnifi backup." : e.message;
    note.classList.add("error");
  };
  if (!s.cameras) {
    const file = make("input"), pick = button("Restore backup", () => file.click());
    file.type = "file";
    file.accept = ".json,application/json";
    file.hidden = true;
    pick.className = "quiet";
    file.onchange = async () => {
      const chosen = file.files[0];
      if (!chosen) return;
      pick.disabled = true;
      note.classList.remove("error");
      note.textContent = "Restoring backup…";
      try {
        setupState = await api("restore", {backup: JSON.parse(await chosen.text())});
        openStep = null;
        if (setupState.linked && setupState.cameras) {
          await showOverview();
          message("notice", "Backup restored. Your cameras are starting.");
        } else renderSetup();
      } catch (e) { failed(e); }
      finally { pick.disabled = false; file.value = ""; }
    };
    box.append(make("h2", "Move to a new system"), make("p", "If NestUnifi is running on another system, stop it there first because both installations would use the same network addresses. Restore the backup here to skip the setup steps above."), pick, file, note);
    return;
  }
  // A button that asks the server for a file and hands it to the browser.
  const download = (title, action, name) => {
    const btn = button(title, async () => {
      btn.disabled = true;
      note.classList.remove("error");
      note.textContent = "";
      try {
        const link = make("a");
        link.href = URL.createObjectURL(new Blob([JSON.stringify(await api(action), null, 2)], {type: "application/json"}));
        link.download = "nestunifi-" + name + "-" + new Date().toISOString().slice(0, 10) + ".json";
        document.body.append(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(link.href), 1000);
      } catch (e) { failed(e); }
      finally { btn.disabled = false; }
    });
    btn.className = "quiet";
    return btn;
  };
  box.append(make("h2", "Backup"), make("p", "This file contains your settings and your Google connection. Keep it safe and private. Anyone with the file can view your cameras."),
    download("Download backup", "backup", "backup"),
    make("h2", "Troubleshooting"), make("p", "The diagnostic file contains the version, each component's status, recent logs, and your camera names and network addresses. Passwords, keys, and the Google connection are excluded. Attach the file when reporting a problem."),
    download("Download diagnostics", "diagnose", "diagnose"), note);
}
// Several cameras side by side in one picture, with the sound of all of them in one track: first to look at, then
// as a camera of its own that a recorder can adopt.
function showMix() {
  const form = el("mixForm"), note = make("p", undefined, "message"), row = submit("Add as camera");
  note.setAttribute("role", "status");
  const checks = devices.filter(cam => !cam.paused && !cam.parts).map(cam => {
    const label = make("label", undefined, "pick"), check = make("input");
    check.type = "checkbox";
    check.value = cam.id;
    check.disabled = !cam.live;
    label.append(check, cam.name + (cam.live ? "" : " · no video"));
    return label;
  });
  // The chosen cameras, in the order of the list. Gives nothing and says why when the number does not fit.
  const chosen = () => {
    const picked = checks.map(label => label.firstChild).filter(check => check.checked);
    const fits = picked.length >= 2 && picked.length <= 4;
    note.textContent = fits ? "" : "Choose two to four cameras.";
    note.classList.toggle("error", !fits);
    return fits ? picked : null;
  };
  const look = button("Preview", () => {
    const picked = chosen();
    if (picked) watch({name: "Combined View", trial: picked.map(check => check.value)});
  });
  look.className = "quiet";
  row.prepend(look);
  form.replaceChildren(make("p", "Choose two to four cameras. NestUnifi places their video side by side and mixes their audio. Preview the result or add it as a camera. It gets its own network address, and you can adopt it in UniFi Protect like any other camera."),
    make("p", "Combining video uses processing power for as long as someone is watching. If Protect records the combined view continuously, that processing runs around the clock."), ...checks, row, note);
  form.onsubmit = e => {
    e.preventDefault();
    const picked = chosen();
    if (!picked) return;
    modal("Add combined view");
    el("fields").append(make("p", picked.map(check => check.parentNode.textContent).join(" + ")));
    const field = inputName("Combined View"), password = passwordFields();
    field.select();
    el("fields").append(make("p", "Adopt the view in UniFi Protect with the username " + devices.find(cam => cam.id === picked[0].value).username + " and this password."));
    onSubmit("Add", async () => {
      const result = await api("mixadd", {ids: picked.map(check => check.value), name: field.value, password: password.value});
      el("mix").hidden = true;
      el("overview").hidden = false;
      return result;
    });
  };
  el("overview").hidden = true;
  el("mix").hidden = false;
}
el("openMix").onclick = showMix;
el("mixClose").onclick = () => showOverview().catch(e => message("notice", e.message, true));
function showSetup(note) {
  el("overview").hidden = true;
  el("setup").hidden = false;
  renderSetup(note);
}
function showOverview() {
  el("setup").hidden = el("mix").hidden = true;
  el("overview").hidden = false;
  return refresh();
}
el("healthFix").onclick = async () => {
  try {
    setupState = await api("setup");
    openStep = repairStep;
    showSetup();
  } catch (e) { message("notice", e.message, true); }
};
el("setupClose").onclick = () => showOverview().catch(e => message("notice", e.message, true));
el("openSetup").onclick = async () => {
  try {
    setupState = await api("setup");
    openStep = null;
    showSetup();
  } catch (e) { message("notice", e.message, true); }
};
async function start() {
  const back = new URLSearchParams(location.search), returning = location.pathname === "/oauth2callback";
  let note;
  // Take the one-time code out of the address bar and the history before anything else.
  if (returning) history.replaceState(null, "", "/");
  try {
    if (returning && back.get("code")) {
      message("notice", "Finishing the Google connection. This may take a minute…");
      try { setupState = await api("code", {code: back.get("code"), state: back.get("state")}); }
      catch (e) { note = [e.message, true]; }
    } else if (returning) note = ["Google did not grant access. Restart this step.", true];
    setupState = setupState || await api("setup");
    el("openSetup").hidden = false;
    if (returning || !setupState.linked || !setupState.cameras) showSetup(note);
    else await showOverview();
    message("notice");
  } catch (e) { message("notice", e.message, true); }
}
start();
