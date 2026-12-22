import type { TrailCard } from './mountain.ts';

/** Schematic junctions in board order, numbered separately on each map. */
const long = [
  [115, 367, 'M512 170 Q387 161 349 228 T202 288 Q52 313 115 367 T197 437 C119 488 385 470 317 514 S446 536 473 589'],
  [289, 304, 'M520 174 Q435 191 398 232 L289 304 Q201 341 285 374 T311 447 L403 481 377 516 494 588'],
  [416, 423, 'M528 179 L446 241 506 270 368 313 425 340 339 379 416 423 369 454 479 489 433 514 518 590'],
  [591, 318, 'M538 178 L527 228 583 263 Q649 274 591 318 L500 380 574 420 507 473 589 497 536 535 547 590'],
  [735, 407, 'M546 175 Q660 178 626 224 L745 267 667 308 794 345 675 369 735 407 635 452 709 471 608 516 632 534 565 591'],
  [927, 325, 'M551 163 L689 196 818 252 788 275 927 325 841 359 Q1006 374 907 403 L777 439 859 465 746 490 776 511 665 542 591 590'],
] as const;
const mountain = [
  [227, 375, 'M512 170 Q414 170 325 245 L154 300 Q115 318 161 317 L344 301 Q386 299 346 319 L227 375 L122 403 Q87 418 129 421 L341 408 Q382 410 346 426 L225 475 Q190 491 230 492 L389 499 Q441 504 397 526 L360 544 488 589'],
  [537, 289, 'M531 177 L449 250 Q425 271 464 267 L615 236 Q652 232 619 250 L537 289 427 337 Q391 359 439 355 L608 331 Q649 324 616 347 L435 443 Q395 466 440 462 L584 431 Q625 421 597 447 L476 524 Q455 541 487 546 L535 590'],
  [867, 362, 'M551 164 L705 201 863 280 Q891 301 851 294 L714 267 Q674 259 708 281 L867 362 971 387 Q1016 400 964 410 L771 423 Q728 428 768 440 L856 460 Q888 473 841 480 L659 506 Q614 516 661 525 L734 534 Q767 540 726 551 L586 589'],
  [685, 397, 'M542 169 L651 211 672 278 637 313 709 337 685 397 566 415 Q535 424 568 432 L720 465 Q756 477 716 484 L608 500 Q554 514 594 541 L559 590'],
  [391, 375, 'M522 175 L404 244 Q381 257 385 284 L391 375 459 384 386 473 Q376 485 396 485 L441 485 446 531 511 590'],
  [125, 476, 'M505 161 L383 177 327 219 253 222 187 268 105 294 62 338 156 358 52 400 86 439 177 444 125 476 256 518 222 543 323 559 467 590'],
  [760, 242, 'M563 157 L649 178 760 242 833 252 932 302 Q961 319 925 321 L772 329 797 375 738 401 897 436 848 454 882 485 773 497 804 523 693 551 603 590'],
  // Rock Lab: two banks low on the hill, then straight down to the village.
  [577, 470, 'M560 420 Q500 432 528 450 L577 470 Q628 486 572 502 L548 520 540 590'],
] as const;
const short = [
  [102, 404, 'M514 174 Q345 176 282 239 T147 310 C-10 353 244 353 102 404 S198 489 242 523 430 510 475 590'],
  [252, 321, 'M520 178 C469 222 330 198 336 258 S206 277 252 321 119 411 248 426 195 490 391 501 Q472 507 492 590'],
  [342, 425, 'M525 178 C468 239 375 246 410 298 S260 333 312 375 428 377 342 425 486 448 443 510 L513 590'],
  [491, 339, 'M537 181 C559 227 420 242 484 278 S434 307 491 339 C578 395 416 391 488 447 S477 483 537 590'],
  [642, 410, 'M543 177 Q621 216 561 257 L653 310 577 369 642 410 561 467 600 508 560 590'],
  [764, 293, 'M548 167 Q661 165 648 214 T764 293 L693 321 750 370 683 422 715 463 Q726 496 639 518 L582 589'],
  [916, 393, 'M549 160 L737 206 822 283 945 311 857 352 916 393 792 436 862 460 716 513 613 586'],
] as const;

/** Rows of offset woodcuts, with each tree reused by reference. */
function grove(x: number, y: number, count: number, scale: number, slope = 0) {
  let trees = '';
  for (let i = 0; i < count; i++) {
    const h = scale * (0.65 + 0.05 * (i * 7 % 13));
    trees += `<use href="#fir" transform="translate(${Math.round(x + i * 18 * scale)} ${Math.round(y + i * slope + (i * 29 % 21) * scale)}) scale(${h.toFixed(2)})"/>`;
  }
  return trees;
}

export const panorama = `<svg class="panorama" viewBox="0 0 1100 660" aria-hidden="true" xmlns="http://www.w3.org/2000/svg">
  <defs>
    <linearGradient id="lodgeSky" x2="0" y2="100%"><stop stop-color="var(--sky)"/><stop offset="1" stop-color="var(--horizon)"/></linearGradient>
    <linearGradient id="hill" x2="0" y2="100%"><stop stop-color="var(--grass)"/><stop offset="1" stop-color="var(--wood)"/></linearGradient>
    <pattern id="cuts" width="160" height="48" patternUnits="userSpaceOnUse" fill="var(--snow)">
      <path d="M6 15l41 -4 -24 6zM54 38l89 -16 -63 15zM121 42l10 -2 -6 3zM102 9l34 -6 -27 7zM20 42l7 -2 -4 3z"/>
    </pattern>
    <path id="fir" fill="currentColor" d="M-3 0v-11l-15 3 12-20-9 4 11-19-7 4 9-18-4 2 6-23 8 27-4-4 9 19-8-5 12 20-9-4 12 19-17-4V0z"/>
    <g id="cabin" stroke="var(--pine)" stroke-width="3.5" stroke-linejoin="round">
      <path fill="#975944" d="M0 0h89v-47H0z"/><path fill="#f2b96b" d="M0 0h51v-45L27-68 0-43z"/>
      <path fill="#db552e" d="M27-69h41l31 29H54z"/><path d="M-8-37l35-32 31 31M0-26h89M0-6h89" fill="none"/>
      <path fill="#ffe494" d="M7-36h8v6H7zm28 0h8v6h-8zM59-20h8v9h-8zm15 0h8v9h-8z"/>
      <path fill="var(--pine)" d="M19 0v-19h12V0z"/><path d="M10-47l17-16 15 15m-12-18h38" fill="none" stroke="#fff6d5"/>
    </g>
    <g id="bike" fill="none" stroke="var(--pine)" stroke-width="5" stroke-linecap="round" stroke-linejoin="round">
      <circle cx="-28" cy="0" r="18"/><circle cx="28" cy="0" r="18"/>
      <path stroke="var(--frame)" d="M-28 0l15-20 31 1L-4 4zM-14-23L-4 4"/>
      <path stroke-width="3" d="M-18-24h10M13-28h7M28 0L14-27"/>
    </g>
    <g id="chair" stroke="var(--pine)" stroke-width="5" stroke-linecap="round" stroke-linejoin="round">
      <path fill="none" d="M-6 5l17-11M0 0v19l-26 20v43h57V71M-27 63H9"/>
      <path fill="var(--pants)" d="M-19 66l33 2 9 28-10 3-9-20h-22z"/>
      <path fill="var(--jersey)" d="M-22 65l4-28 14 1 9 16 16 3-1 9-21-3-6-6 1 10z"/>
      <path fill="var(--helmet)" d="M-19 35a12 12 0 0 1 19-15l8 4-4 12-14 5z"/>
      <path stroke="var(--stripe)" d="M-21 28l12-4M-17 51l7 3"/>
      <use href="#bike" transform="translate(-10 116) rotate(-22) scale(.85)"/>
    </g>
    <g id="station">
      <use href="#cabin"/><path stroke="var(--pine)" stroke-width="4" d="M41-68v-42"/>
      <path fill="#ff692a" d="M42-109l50 9-50 10z"/>
    </g>
    <path id="cloud" fill="var(--snow)" d="M-150 0l78-8 19-10 27-3 32-18 47 4 19 13 32 4 18 10 70 4-30 5z"/>
  </defs>
  <path fill="var(--sky)" d="M-1800-1600H3000V500H-1800z"/>
  <path fill="url(#lodgeSky)" d="M-1800-150H3000V410H-1800z"/>
  <g fill="var(--sun)"><circle cx="881" cy="70" r="108" opacity=".12"/><circle cx="881" cy="70" r="84" opacity=".23"/><circle cx="881" cy="70" r="69"/></g>
  <g class="stars" fill="#fffad5"><path d="M48 77h4v4h-4zm59-93h3v3h-3zm91 85h3v3h-3zm84-94h4v4h-4zm206 38h5v5h-5zm217-89h4v4h-4zm49 161h4v4h-4zm162-100h4v4h-4zm89 51h3v3h-3z"/><path d="M160 21l3 9 9 3-9 3-3 9-3-9-9-3 9-3zM648 32l2 7 7 2-7 2-2 7-2-7-7-2 7-2z"/></g>
  <g class="clouds" opacity=".66"><use href="#cloud" x="42" y="49"/><use href="#cloud" x="348" y="86"/><use href="#cloud" x="991" y="112"/><use href="#cloud" x="760" y="-26"/></g>
  <path fill="var(--far)" d="M-1800 108H-350L-54 29 126 174 208 94 278 138 373 32 482 127 681 85 734 138 802 86 958 197 1116 31 1291 147 1548 76H3000V830H-1800z"/>
  <path fill="var(--snow)" d="M136 163l72-69 70 44-51-18 9 26-40-29zM318 94l55-62 70 64-58-29 30 48-47-51-24 35 3-20zM757 121l45-35 91 67-81-40 12 23-31-25z"/>
  <path fill="var(--ridge)" d="M-1800 300H-221L75 98 115 104 146 148 163 137 239 212 326 165 370 173 431 103 466 97 572-32 633 42 673 52 773 170 852 143 896 175 1006 73 1070 128 1201 202 1530 98H3000V724H-1800z"/>
  <path fill="var(--far)" d="M-45 182L75 98l-5 76 25-23-21 95zM326 165l44 8-129 122zM401 190L572-32 502 145l-8-47zM721 198l131-55-38 56zM903 175l103-102-55 126z"/>
  <path fill="var(--snow)" d="M-19 162L75 98l40 6 31 44 17-11 62 61-64-38-13 17-51-44 14 53-42-64-15 36 3-24zM377 171l54-68 35-6L572-32l61 74 40 10 100 118-98-75 18 35-95-96 23 76-57-79-37 59 4-34-75 78-18-7zM886 187l120-114 64 55 97 54-128-49-30-31-5 32-15-19-58 49 7-16z"/>
  <path fill="var(--pine)" opacity=".45" d="M573-25l28 41 23 13 14 32 35 8 75 90-100-80L683 126l-71-59zM76 105l27 14 67 83-37-21-8 12zM1007 82l20 28 66 73-48-29 12 35z"/>
  <g stroke="var(--pine)" stroke-linecap="round" stroke-width="3" fill="none"><path d="M265 39l12 2 6 7 7-8 14-5M316 13l9 3 5 5 11-7M333 57l7 4 10-6"/></g>
  <path fill="var(--mist)" d="M-700 140l850 80 201-11-159 28 360 22 574-68 624 50-700 22-647 100-1002-33z"/>
  <path fill="var(--wood)" d="M-1800 186L29 225 259 367 853 289 1040 243 1300 129 3000 182V1070H-1800z"/>
  <path fill="url(#hill)" d="M-560 615L-51 345 140 282 246 215 341 205 482 147 574 140 664 161 713 190 790 190 884 251 1070 325 1430 620 656 713 182 671z"/>
  <path fill="var(--slope)" d="M-277 510l468-194 173-96 113-33-147 79-18 35-222 85 125-18-65 39-227 148zM438 187l102-37 104 10 169 89-205-56 119 64 37 63-100-68-130-36-185 90zM479 265l-119 79 49-13-129 75 182-71-98 79 71-24 123-94zM742 200l92 27 150 82 56 62-126-42 47 52-114-53zM255 461l217-75-150 96zM609 465l397-109-153 78 151-34-223 109z"/>
  <path fill="var(--grass)" d="M64 364l176-78 164-32-206 56zM505 340l194-67-50 38zM215 474l92-38 144-36-144 56zM480 582l242-102 162-30-91 47zM135 565l144-74 147-28z"/>
  <path fill="url(#cuts)" opacity=".23" d="M-99 402l490-203 140-60 267 73 368 166-45 260H0z"/>
  <g color="var(--wood)">
    ${grove(71, 290, 29, 0.51, -2.9)}${grove(372, 219, 14, 0.39, -2)}${grove(667, 185, 14, 0.44, 2.4)}${grove(831, 253, 24, 0.54, 3)}
    ${grove(197, 363, 10, 0.72, -4)}${grove(375, 332, 9, 0.59, -3)}${grove(524, 305, 8, 0.45, -1)}${grove(671, 373, 11, 0.6, -3)}${grove(849, 335, 9, 0.6, -3)}
    ${grove(232, 460, 12, 0.62, -2.5)}${grove(354, 492, 7, 0.82, -4)}${grove(520, 468, 7, 0.73, -2)}${grove(738, 510, 13, 0.86, -3)}
  </g>
  <path fill="var(--water)" d="M1080 332l-17 80-124 79 47 41-167 21-46 42-91 32 40 38-236 35-73 105 241 247-117-246 55-58 236-75-84-48 60-27 8-33 204-28-53-43 103-81z"/>
  <path fill="var(--snow)" opacity=".8" d="M963 516l26 18-167 21 156-23zM734 621l65-30-15 18zM704 666l-47 17-181 29z"/>
  <g color="var(--pine)">${grove(-134, 341, 17, 1.05, -1)}${grove(960, 379, 19, 1.03, -4)}${grove(67, 535, 11, 1.34, 1)}${grove(874, 617, 14, 1.3, -5)}</g>
  <path fill="var(--slope)" d="M-34 636l374-113 143 22 200-8 110 68-195 70-461 40z"/>
  <path fill="var(--sand)" d="M443 519l109 20 80-15-34 27 64 35 86 7-163 29-143-19-206 41 149-55 125-4z"/>
  <g fill="none" stroke="var(--pine)" stroke-width="3">
    <path d="M-293 581L520 130M-293 591L520 140M-21 430h42m-21 0v114m-8 0h16M260 287h36m-18 0v72m-9 0h18"/>
    <g class="cable"><use href="#chair" transform="translate(20 407) scale(.36)"/><use href="#chair" transform="translate(235 288) scale(.33)"/><use href="#chair" transform="translate(449 169) scale(.29)"/></g>
  </g>
  <g class="map-lines" fill="none" stroke-linecap="round" stroke-linejoin="round">
    <g class="route-choices"></g>
    <path class="route-halo" stroke="#fff7d1" stroke-width="20"/><path class="route-now" stroke="#ff6126" stroke-width="12"/>
  </g>
  <use href="#station" transform="translate(501 167) scale(.85)"/>
  <g class="base"><use href="#cabin" transform="translate(339 584) scale(.81)"/><use href="#cabin" transform="translate(424 582) scale(.57)"/><use href="#cabin" transform="translate(619 580) scale(.73)"/>
    <use href="#station" transform="translate(564 619) scale(1.06)"/><use href="#cabin" transform="translate(426 625) scale(1.18)"/><use href="#cabin" transform="translate(699 613) scale(.75)"/>
  </g>
  <path fill="var(--pine)" d="M-1800 330L-5 516 236 615 438 660 613 672 934 593 1222 505 3000 257V2000H-1800z"/>
  <g color="var(--pine)">${grove(-314, 500, 16, 2.64, 13)}${grove(864, 641, 17, 2.32, -17)}</g>
  <g class="map-lines" fill="var(--pine)" font-size="20" font-weight="900" text-anchor="middle" letter-spacing="3">
    <path d="M477 15h145v34h-64l-10 11-9-11h-62zM470 620h150v35H470z"/><text fill="#fffbe7" x="550" y="39">SUMMIT</text><text fill="#fffbe7" x="547" y="645">VILLAGE</text>
  </g>
  <g class="ascent" stroke="var(--pine)" stroke-width="7"><path d="M-1050 1078L2200-719M-1050 1100L2200-697"/><g class="ascending-chair"><use href="#chair" transform="translate(224 374) scale(1.85)"/></g></g>
  <g class="summit-art">
    <path fill="var(--grass)" stroke="var(--pine)" stroke-width="9" d="M-630 483L317 356 604 373 823 444 1550 470V900H-630z"/>
    <path fill="var(--sand)" d="M325 356l150 7-96 58 447 61 410 247H-220l400-230 330-14-223-58z"/>
    <use href="#station" transform="translate(504 404) scale(3.28)"/>
    <use href="#bike" transform="translate(480 490) rotate(-5) scale(3.2)"/>
    <g color="var(--pine)">${grove(859, 439, 10, 2.6, 4)}${grove(-250, 450, 12, 2.5, -6)}</g>
  </g>
  <g class="corral-art" stroke="var(--pine)" stroke-width="8">
    <path fill="var(--sand)" d="M400 428h260l811 352H-320z" stroke="none"/>
    <path fill="#ef6935" d="M160 560V184h749v376h-54V290H214v270z"/>
    <path fill="#fff8d6" d="M160 366h54v44h-54zm0 92h54v44h-54zm695-92h54v44h-54zm0 92h54v44h-54z"/>
    <path stroke-width="5" fill="none" d="M-320 270Q211 390 534 291Q1000 419 1510 220"/>
    <path stroke="none" fill="#ffb736" d="M-20 320l52 4-32 59zM77 325l49 2-25 57zM234 330l48-1-19 51zM331 327l48-8-18 60zM686 321l45 5-30 51zM773 332l49 5-32 53zM932 338l49-3-20 54zM1037 333l54-6-13 55z"/>
    <text x="534" y="264" text-anchor="middle" font-size="84" font-style="italic" font-weight="1000" letter-spacing="8" fill="#fff9de" stroke="none">FINISH</text>
    <use href="#bike" transform="translate(750 513) rotate(4) scale(2.84)"/>
  </g>
</svg>`;

const maps = { long, mountain, short };

export function markRoute(map: Element, trails: TrailCard[], selected: TrailCard) {
  const range = selected.range;
  const routes = maps[range];
  const pins = map.querySelector<HTMLElement>('.markers')!;
  if (pins.dataset.range !== range) {
    pins.dataset.range = range;
    map.querySelector('.route-choices')!.innerHTML = routes.map(([, , d]) =>
      `<path d="${d}" stroke="var(--pine)" stroke-width="11" stroke-opacity=".65"/><path d="${d}" stroke="#fff9de" stroke-width="6"/>`).join('');
    pins.innerHTML = trails.map((t, i) => {
      const [x, y] = routes[i]!;
      return `<button data-route="${t.id}" title="${t.name}" tabindex="-1" style="left:${x / 11}%;top:${y / 6.6}%">${i + 1}</button>`;
    }).join('');
  }
  for (const marker of pins.querySelectorAll('button')) marker.classList.toggle('picked', marker.dataset.route === selected.id);
  const d = routes[trails.indexOf(selected)]![2];
  map.querySelector('.route-now')!.setAttribute('d', d);
  map.querySelector('.route-halo')!.setAttribute('d', d);
}
