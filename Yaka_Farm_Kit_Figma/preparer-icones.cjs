const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const {execFileSync} = require("node:child_process");
const {components,boards} = require("./design.js")();

process.chdir(__dirname);
const packageVersion = "@untitledui/icons@0.0.23";
const iconNames = new Set();
function collect(node) {
 if (node.type === "icon") iconNames.add(node.key);
 for (const child of node.children || []) collect(child);
}
for (const item of [...components,...boards]) collect(item);

const temp = fs.mkdtempSync(path.join(os.tmpdir(),"yaka-icones-"));
const npm = process.platform === "win32" ? "npm.cmd" : "npm";
try {
 // npm downloads the publisher's package. Package scripts are skipped.
 const [entry] = JSON.parse(execFileSync(npm,["pack",packageVersion,"--ignore-scripts","--json"],{
  cwd:temp,encoding:"utf8",shell:process.platform==="win32"
 }));
 if (!entry || entry.filename !== "untitledui-icons-0.0.23.tgz") throw new Error("Archive inattendue.");
 const archive = path.join(temp,entry.filename);
 const icons = {};
 for (const name of iconNames) {
  if (!/^[A-Za-z][A-Za-z0-9]+$/.test(name)) throw new Error("Nom d’icône invalide.");
  const source = execFileSync("tar",["-xOzf",archive,"package/dist/"+name+".js"],{encoding:"utf8"});
  // Read the vector geometry as data. The package's JavaScript is never executed.
  const matches = [...source.matchAll(/createElement\("path",\{d:"([Mm][0-9a-zA-Z.,+\s-]+)"\}/g)];
  if (matches.length !== 1) throw new Error("Forme inattendue pour "+name);
  icons[name] = matches[0][1];
 }
 fs.writeFileSync("icones-locales.json",JSON.stringify(icons));
 execFileSync(process.execPath,["reconstruire.cjs"],{stdio:"inherit"});
 console.log(icons && iconNames.size+" icônes officielles intégrées aux planches et au générateur Figma.");
} finally {
 fs.rmSync(temp,{recursive:true,force:true});
}
