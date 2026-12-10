/**
 * Opening logo animation, played once when the installed app (Play Store app or home-screen app) opens.
 *
 * The phone first shows a small, still logo (the Android splash: android/app/src/main/res/drawable-xxx/splash.png,
 * same size and look as the tile below). The page then takes over with this overlay, which starts from that
 * same logo, bounces it, pings the coral dot, lifts in the wordmark and fades away (about 1.6 s). The app keeps
 * loading underneath, so it never slows start-up. A tap skips it.
 *
 * Skipped when: not opened as an installed app, already played in this session, Animations is off in
 * Settings, or the device asks for reduced motion. Add ?intro=1 to any URL to see it in a normal browser.
 *
 * It is injected by an inline script (not rendered by React) so it is on screen from the very first paint
 * and React's hydration skips it. Styles live in globals.css under "Opening logo".
 */
const MARK =
  `<svg viewBox="0 0 100 100" aria-hidden="true">` +
  `<rect class="pi-stem" x="16" y="12" width="18" height="78" rx="9" fill="currentColor"/>` +
  `<path class="pi-tail" d="M68 60l15 17-3-21z" fill="currentColor"/>` +
  `<circle class="pi-ring" cx="56" cy="40" r="23" fill="none" stroke="currentColor" stroke-width="15"/>` +
  `<circle class="pi-ping" cx="56" cy="40" r="7.5" fill="none" stroke="#FF6B57" stroke-width="3"/>` +
  `<circle class="pi-dot" cx="56" cy="40" r="7.5" fill="#FF6B57"/>` +
  `</svg>`;

const HTML =
  `<div class="pi-wrap"><div class="pi-tile">${MARK}</div>` +
  `<div class="pi-word">Psy<span>Huddle</span></div></div>`;

export const PLAY_INTRO = `(function(){try{
var q=/[?&]intro=1/.test(location.search);
var app=matchMedia('(display-mode: standalone)').matches||matchMedia('(display-mode: fullscreen)').matches||navigator.standalone===true||document.referrer.indexOf('android-app://')===0;
var seen=sessionStorage.getItem('psy_intro');
var still=localStorage.getItem('psy_motion')==='off'||matchMedia('(prefers-reduced-motion: reduce)').matches;
if(!q&&(!app||seen||still))return;
sessionStorage.setItem('psy_intro','1');
var d=document.createElement('div');d.id='psy-intro';d.setAttribute('aria-hidden','true');d.innerHTML=${JSON.stringify(HTML)};
document.body.appendChild(d);
var gone=function(){if(d.parentNode)d.parentNode.removeChild(d)};
d.addEventListener('click',function(){d.className='pi-skip';setTimeout(gone,200)});
setTimeout(gone,1700);
}catch(e){}})()`;
