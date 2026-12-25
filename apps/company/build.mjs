import { cp, mkdir, readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

process.chdir(fileURLToPath(new URL(".", import.meta.url)));
const local = process.argv.includes("--local");
const links = JSON.parse(await readFile("links.json", "utf8"));
const roles = ["customer", "rider", "merchant"];
function address(value) {
  const url = new URL(value);
  if (url.protocol !== "https:" && !(local && url.hostname === "localhost" && url.protocol === "http:")) {
    throw new Error("Use HTTPS app links");
  }
  if (url.username || url.password) throw new Error("Credentials in app URL");
  return url.href.replaceAll("&", "&amp;").replaceAll('"', "&quot;");
}
let html = await readFile("index.html", "utf8");
for (const [i, role] of roles.entries()) {
  const prefix = "OMINO_" + role.toUpperCase();
  const label = role.charAt(0).toUpperCase() + role.slice(1);
  const site = process.env[prefix + "_WEB_URL"] || (local ? "http://localhost:" + [3000,3002,3003][i] : links[role].web);
  const apk = process.env[prefix + "_ANDROID_URL"] || links[role].android;
  const webLink = site
    ? '<a class="primary" aria-label="Open ' + label + ' web app" href="' + address(site) + '">Open web app <span>↗</span></a>'
    : '<span class="unavailable">Web app coming soon</span>';
  html = html.replaceAll("{{" + role + ".web}}", () => webLink)
    .replaceAll("{{" + role + ".apk}}", () => address(apk));
}
await mkdir("dist", {recursive:true});
await cp("public", "dist", {recursive:true});
await writeFile("dist/index.html", html);
for (const page of ["privacy-policy", "terms-and-conditions", "contact"]) {
  await cp(`${page}.html`, `dist/${page}.html`);
  await mkdir(`dist/${page}`, { recursive: true });
  await cp(`${page}.html`, `dist/${page}/index.html`);
}
