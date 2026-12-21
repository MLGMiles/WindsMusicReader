import { ScrollViewStyleReset, useServerDocumentContext } from "expo-router/html";
import { type PropsWithChildren } from "react";

/**
 * The page around every web route (runs only while the website is built or served): language,
 * mobile viewport, description, and a warning for browsers too old for the site.
 */

/** Written in old-style JavaScript so even a very old browser can run it. */
const OLD_BROWSER_CHECK = `
(function () {
  var fine = true;
  try {
    fine = !!(Array.prototype.at && Object.hasOwn && window.structuredClone &&
      typeof Promise.allSettled === "function" && window.CSS && CSS.supports && CSS.supports("display", "flex"));
  } catch (error) { fine = false; }
  if (fine) return;
  document.addEventListener("DOMContentLoaded", function () {
    var bar = document.createElement("div");
    bar.setAttribute("style", "position:fixed;top:0;left:0;right:0;z-index:99999;background:#fff3cd;color:#664d03;padding:10px 16px;font:15px system-ui,sans-serif;text-align:center");
    bar.textContent = "Your browser is out of date, so this site may not work properly. Please update to a recent version of Chrome, Edge, Firefox or Safari.";
    document.body.appendChild(bar);
  });
})();`;

export default function Root({ children }: PropsWithChildren) {
  const { headNodes, bodyNodes, htmlAttributes, bodyAttributes } = useServerDocumentContext();
  return (
    <html lang="en" {...htmlAttributes}>
      <head>
        <meta charSet="utf-8" />
        <meta httpEquiv="X-UA-Compatible" content="IE=edge" />
        <meta name="viewport" content="width=device-width, initial-scale=1, shrink-to-fit=no" />
        <meta
          name="description"
          content="Winds Music Reader: read, mark up and practice from your sheet music on iPhone, iPad and in your browser."
        />
        <meta name="theme-color" content="#1A5AA6" />
        <title>Winds Music Reader</title>
        <script dangerouslySetInnerHTML={{ __html: OLD_BROWSER_CHECK }} />
        <ScrollViewStyleReset />
        {headNodes}
      </head>
      <body {...bodyAttributes}>
        <noscript>Winds Music Reader needs JavaScript. Please turn it on in your browser.</noscript>
        {children}
        {bodyNodes}
      </body>
    </html>
  );
}
