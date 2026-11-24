const fs = require("node:fs");
const local = fs.existsSync("icones-locales.json") ? JSON.parse(fs.readFileSync("icones-locales.json","utf8")) : {};
const parts = ["design.js","icones.cjs","figma.js"].map(name=>fs.readFileSync(name,"utf8"));
const grain = fs.readFileSync("Textures/Grain_papier.png").toString("base64");
fs.writeFileSync("code.js",parts[0]+"\n"+parts[1]+"\nconst yakaIcons = "+JSON.stringify(local)+
 ";\nconst yakaGrain = "+JSON.stringify(grain)+";\n"+parts[2]);
require("./export.cjs");
