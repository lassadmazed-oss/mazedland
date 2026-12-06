/**
 * No pinch or double-tap zoom on the page inside the installed app (2026-12-06,
 * the owner from his Android phone and tablet: « remove the zoom … it's so bad »).
 *
 * In a browser tab the page keeps its zoom (`maximumScale: 5`,
 * src/app/layout.tsx): someone who needs bigger text can still have it there,
 * and a page that cannot be zoomed costs it points with search engines' audits.
 * Installed, Mazed is an app, and an app's screen does not swim under the
 * fingers; so when the page opens as the installed app (display-mode
 * standalone, fullscreen or minimal-ui; `navigator.standalone` on iPhone) the
 * viewport becomes `maximum-scale=1, user-scalable=no`. The photos' own zoom in
 * the full-screen gallery is drawn by the page (src/components/listing/usePhotoZoom.ts),
 * not by the browser, and still works. Android's « force zoom » accessibility switch still
 * wins: the person who needs it keeps it.
 *
 * Runs as an inline script in <head> (src/app/[locale]/layout.tsx), before the
 * first paint, when the setting `app_no_zoom` is on. EVERY viewport tag is
 * locked, and <head> is watched: Next adds a second tag about 280 ms in, when
 * the page comes alive (React puts it in <head>), and the browser follows the
 * last one. Locking only the first left the app zooming to 5× (measured on a
 * local build, 2026-12-06).
 */
export const APP_NO_ZOOM_SCRIPT = `(function(){try{var w=window,d=document,m=w.matchMedia;var app=(m&&m("(display-mode: standalone), (display-mode: fullscreen), (display-mode: minimal-ui)").matches)||w.navigator.standalone===true;if(!app)return;var h=d.head;if(!h)return;var fix=function(c){c=c||"";if(/maximum-scale=1(?![0-9.])/.test(c)&&/user-scalable=no/.test(c))return null;return c.split(",").map(function(s){return s.trim()}).filter(function(s){return s&&!/^(maximum-scale|minimum-scale|user-scalable)\\s*=/i.test(s)}).concat(["maximum-scale=1","user-scalable=no"]).join(", ")};var lock=function(){var vs=d.querySelectorAll('meta[name="viewport"]');for(var i=0;i<vs.length;i++){var c=fix(vs[i].getAttribute("content"));if(c!==null)vs[i].setAttribute("content",c)}};lock();new MutationObserver(lock).observe(h,{childList:true,subtree:true,attributes:true,attributeFilter:["content"]})}catch(e){}})();`;
