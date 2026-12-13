import { AD_OPTOUT_COOKIE, META_PIXEL_ID, viewContentForPath } from "../meta-events.js";

// Meta Pixel (dataset "Apex Website"), live site only. It does not load when the browser sends
// Global Privacy Control or the visitor chose "do not share" on /privacy. autoConfig is off, so
// Meta does not track button clicks or read page data by itself: the site sends only PageView
// here and ViewContent, Contact and Lead from script.js (with the same event_id as the worker's
// Conversions API copy). No <noscript> image: it would ignore the visitor's choice.
// window.apexMetaViewContent is this page's ViewContent data (meta-events.js), or null.
export const renderMetaPixelSnippet = (route, liveSiteTest) => `<!-- Meta Pixel -->
<script>
  window.apexMetaViewContent = ${JSON.stringify(viewContentForPath(route))};
  try { window.apexAdsOptOut = navigator.globalPrivacyControl === true || /(?:^|;\\s*)${AD_OPTOUT_COOKIE}=1(?:;|$)/.test(document.cookie); } catch (e) { window.apexAdsOptOut = false; }
  if (${liveSiteTest} && !window.apexAdsOptOut) {
    !function(f,b,e,v,n,t,s){if(f.fbq)return;n=f.fbq=function(){n.callMethod?n.callMethod.apply(n,arguments):n.queue.push(arguments)};if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';n.queue=[];t=b.createElement(e);t.async=!0;t.src=v;s=b.getElementsByTagName(e)[0];s.parentNode.insertBefore(t,s)}(window,document,'script','https://connect.facebook.net/en_US/fbevents.js');
    fbq('set', 'autoConfig', false, '${META_PIXEL_ID}');
    fbq('init', '${META_PIXEL_ID}');
    fbq('track', 'PageView');
  }
</script>
<!-- End Meta Pixel -->`;

export const renderPrivacyLink = () => '<a class="footer-privacy" href="/privacy" data-footer-privacy>Privacy policy &amp; ad choices</a>';
