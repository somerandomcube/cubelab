// What's new: the list behind the "New" button in the top bar and in Settings. The newest date must be the one in nav.js (NEWS).
export const LIST = [
  { date: '2026-12-31', items: [
    { t: 'CubeLab on your phone', d: 'Every page now fits a phone, upright or sideways: tabs at the bottom, buttons made for a thumb, and a tap anywhere stops the timer. The screen stays on while you solve.', href: 'index.html' },
    { t: 'An app for Android', d: 'The same CubeLab, and your Bluetooth cube connects by itself and stays connected from page to page. On your phone: More, Get the app.', href: 'index.html' },
    { t: 'Turn the virtual cube with a finger', d: 'Swipe a layer and it turns. Drag beside the cube to look around it. In FTO Lab, two fingers zoom and holding a face turns it the other way.', href: 'index.html' },
    { t: 'No more typing the cube’s address', d: 'A browser hides it, on a phone most of all. CubeLab now works it out from the first things your GAN cube says, in half a second, and remembers it.', href: 'index.html' },
    { t: 'Camera Cube loses your cube less often', d: 'Scramble, start the timer and solve: it now keeps following when it can’t read some stickers for a moment. Many more solves come out right, most of all with a camera of 30 pictures a second.', href: 'camera.html' },
    { t: 'Inspection is only inspection', d: 'With inspection on, turning the cube over in your hands is no longer mistaken for moves. The same goes for putting the cube down at the end.', href: 'camera.html' },
    { t: 'A better second look', d: 'When a solve wasn’t read right the first time, Camera Cube now works from the scramble and from the solved cube at once until both agree. If your cube wasn’t solved, it still says so.', href: 'camera.html' },
  ] },
  { date: '2026-12-30', items: [
    { t: 'Camera Cube learned the GAN i4', d: 'Put the camera in front of you and choose it under Train, Tracking model. It reads fast solves with that cube far better than before. For every other cube, General is still the one to use.', href: 'camera.html' },
    { t: 'Camera Cube trusts a good reading', d: 'When the moves it read during your solve end solved, it keeps them. Before, a second look could swap them for wrong ones. The solve report also comes at once then.', href: 'camera.html' },
  ] },
  { date: '2026-12-23', items: [
    { t: 'The Algs part of the Sprint opens', d: 'With an ad blocker on, like the one in Opera, it was an empty screen, and so was every drill on the Algs page. The cube there is also much larger now.', href: 'sprint3.html' },
    { t: 'Your solve as a tape, if you like', d: 'Options, Display, Layout: every turn of your last solve under the time, and a pair that got stuck can be done again. Everything else looks the way it did.', href: 'index.html' },
    { t: 'Shared solves move like your hands', d: 'Videos, links and “Watch it again” tilt the cube the way you held it, if your cube has a gyro. And solutions are written in the hold you really used.', href: 'index.html' },
    { t: 'Camera Cube without setup', d: 'Hold your solved cube still for a second and start turning. It follows fast turns better, and after a solve the next scramble comes by itself.', href: 'camera.html' },
    { t: 'See inside an average', d: 'Click any average on the timer: every solve in it, best and worst marked, with the time each step took. Click a solve to open it.', href: 'index.html' },
    { t: 'Stackmat', d: 'Plug a Stackmat or another speed timer into the microphone jack and its times go straight into your session. Options, “Enter times by”.', href: 'index.html' },
    { t: 'Drills for every cube', d: 'PLL, OLL and F2L drills work with any cube now: scramble, then spacebar. With a Bluetooth cube they still time themselves.', href: 'algs.html' },
    { t: 'Record solves', d: 'Film your solves with a Bluetooth cube and a camera together. The page checks the picture while you solve, and the files stay on your computer.', href: 'record.html' },
    { t: 'Faster everywhere', d: 'Pages open from your own device, also without internet, and nothing jumps around while they load.' },
  ] },
  { date: '2026-12-21', items: [
    { t: 'Share a solve or an average', d: 'As a video, or as a link that replays it on a 3D cube. Open a solve and press Share.', href: 'index.html' },
  ] },
  { date: '2026-12-20', items: [
    { t: '3×3 Sprint', d: 'A short daily session, put together from what costs you the most time in your own solves.', href: 'sprint3.html' },
    { t: 'ZBLL with reviews', d: 'Learn cases in small groups. They come back just before you would forget them.', href: 'zbll.html' },
  ] },
];

const day = (d) => new Date(`${d}T12:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'long' });

export function openNews() {
  const dlg = document.createElement('dialog');
  dlg.className = 'site-dialog'; dlg.setAttribute('aria-labelledby', 'newsHead');
  dlg.innerHTML = `
    <form method="dialog" class="sd-body">
      <header class="sd-head"><h2 id="newsHead">What's new</h2><button class="icon-btn" value="close" aria-label="Close">✕</button></header>
      ${LIST.map((g) => `<section class="sd-sec"><h3>${day(g.date)}</h3>
        <ul class="news">${g.items.map((n) => `<li>${n.href ? `<a href="${n.href}">${n.t}</a>` : `<b>${n.t}</b>`}<p>${n.d}</p></li>`).join('')}</ul></section>`).join('')}
    </form>`;
  document.body.append(dlg);
  dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); });
  dlg.addEventListener('close', () => dlg.remove());
  dlg.showModal();
}
