async function build() {
 const design = makeDesign(figma.command === "jour" ? "jour" : "nuit");
 const {tokens,typography,gaps,radii,components,boards,textureLevels,theme,label} = design;
 const page = figma.currentPage;
 const grain = figma.createImage(figma.base64Decode(yakaGrain));
 if (page.children.some(n=>n.getPluginData("yaka-kit")===theme)) {
  figma.closePlugin("Le kit est déjà présent sur cette page."); return;
 }
 const fonts = {};
 const available = await figma.listAvailableFontsAsync();
 for (const role of ["Regular","Medium","Bold"]) {
  const candidates = [{family:"Satoshi",style:role},{family:"Inter",style:role},{family:"Inter",style:"Regular"}];
  fonts[role] = candidates.find(f=>available.some(a=>a.fontName.family===f.family&&a.fontName.style===f.style)) || candidates[2];
  await figma.loadFontAsync(fonts[role]);
 }
 const boska = available.find(({fontName:f})=>f.family==="Boska"&&f.style==="Variable")?.fontName
  || available.find(({fontName:f})=>f.family==="Boska"&&f.style==="Regular")?.fontName;
 const gambarino = available.find(({fontName:f})=>f.family==="Gambarino"&&f.style==="Regular")?.fontName;
 const hasWeightAxis = boska && typeof figma.getFontFamilyVariationAxes==="function"
  && figma.getFontFamilyVariationAxes("Boska")?.includes("wght");
 const fontFallbacks = [];
 fonts.Boska600 = fonts.Bold;
 fonts.Gambarino = fonts.Regular;
 if (hasWeightAxis) {
  try {
   const font = {...boska,variationSettings:{wght:600}};
   await figma.loadFontAsync(font);
   fonts.Boska600 = font;
  } catch { fontFallbacks.push("Boska Variable 600"); }
 } else fontFallbacks.push("Boska Variable 600");
 if (gambarino) {
  try { await figma.loadFontAsync(gambarino); fonts.Gambarino=gambarino; }
  catch { fontFallbacks.push("Gambarino"); }
 } else fontFallbacks.push("Gambarino");
 if (fonts.Regular.family!=="Satoshi") fontFallbacks.push("Satoshi");
 const collection = figma.variables.createVariableCollection("Yaka Farm / "+label+" / Fondations");
 const mode = collection.defaultModeId;
 collection.renameMode(mode,label);
 const variables={}, styles={}, masters={};
 const rgb = hex => ({r:parseInt(hex.slice(1,3),16)/255,g:parseInt(hex.slice(3,5),16)/255,b:parseInt(hex.slice(5,7),16)/255});
 for (const [name,hex] of Object.entries(tokens)) {
  const v=figma.variables.createVariable(name,collection,"COLOR"); v.setValueForMode(mode,rgb(hex));variables[name]=v;
 }
 for (const [token,values] of [["space",gaps],["radius",radii]]) for (const value of values) {
  const v=figma.variables.createVariable(token+"/"+value,collection,"FLOAT");v.setValueForMode(mode,value);
 }
 for (const [key,[fontSize,lineHeight,weight]] of Object.entries(typography)) {
  const style=figma.createTextStyle();
  const displayNames={DisplayBoska:"Accueil / Boska 600",DisplayGambarino:"Accueil / Gambarino 400"};
  style.name="Yaka Farm / "+label+" / "+(displayNames[key]||key);style.fontName=fonts[weight];style.fontSize=fontSize;
  style.lineHeight={unit:"PIXELS",value:lineHeight};styles[key]=style;
 }
 const paint = key => figma.variables.setBoundVariableForPaint({type:"SOLID",color:rgb(tokens[key])},"color",variables[key]);
 const textureStyles = {};
 for (const [level,opacity] of Object.entries(textureLevels)) {
  const style = figma.createPaintStyle();
  style.name = "Yaka Farm / "+label+" / Grain papier / " + level;
  style.paints = [{type:"IMAGE",scaleMode:"TILE",scalingFactor:1,imageHash:grain.hash,opacity}];
  textureStyles[level]=style;
 }
 const skin=(node,spec)=>{
  node.fills=spec.fill?[paint(spec.fill)]:[];
  if(spec.stroke){node.strokes=[paint(spec.stroke)];node.strokeWeight=spec.stroke==="focus/ring"?2:1;}
  if(spec.r)node.cornerRadius=spec.r;
 };
 async function draw(parent,spec){
  let node;
  if(spec.type==="instance"){
   node=masters[spec.key].createInstance();parent.appendChild(node);
   const values={};
   for(const [name,value] of Object.entries(spec.overrides)){
    const prop=Object.keys(node.componentProperties).find(k=>k.split("#")[0]===name);
    if(prop)values[prop]=value;
   }
   if(Object.keys(values).length)node.setProperties(values);
  } else if(spec.type==="shape"){
   node=figma.createNodeFromSvg('<svg xmlns="http://www.w3.org/2000/svg" width="'+spec.w+'" height="'+spec.h+'"><path fill="'+tokens[spec.fill]+'" d="'+spec.path+'"/></svg>');
   parent.appendChild(node);node.name=spec.name;
  } else if(spec.type==="texture"){
   node=figma.createRectangle();parent.appendChild(node);node.name=spec.name;
   node.resize(spec.w,spec.h);node.cornerRadius=spec.r;
   await node.setFillStyleIdAsync(textureStyles[spec.level].id);
   node.locked=true;
  } else if(spec.type==="icon" && !yakaIcons[spec.key]){
   node=figma.createFrame();parent.appendChild(node);node.name=spec.name;
   node.resize(spec.w,spec.h);node.fills=[];
  } else if(spec.type==="icon"){
   node=figma.createNodeFromSvg('<svg xmlns="http://www.w3.org/2000/svg" width="'+spec.w+'" height="'+spec.h+'" viewBox="0 0 24 24">'+iconPaths(yakaIcons[spec.key],tokens[spec.fill])+'</svg>');
   parent.appendChild(node);node.name=spec.name;
  } else if(spec.type==="text"){
   node=figma.createText();parent.appendChild(node);node.name=spec.name;
   node.fontName=styles[spec.style].fontName;await node.setTextStyleIdAsync(styles[spec.style].id);
   node.characters=spec.value;node.fills=[paint(spec.fill)];
  } else {
   node=spec.type==="frame"?figma.createFrame():figma.createRectangle();parent.appendChild(node);
   node.name=spec.name;node.resize(spec.w,spec.h);skin(node,spec);
   if(spec.children){node.clipsContent=false; for(const child of spec.children)await draw(node,child);}
  }
  node.x=spec.x;node.y=spec.y;return node;
 }
 const startX=page.children.length?Math.ceil(Math.max(...page.children.map(n=>n.x+n.width))/100)*100+160:0;
 const shelf=figma.createFrame(); shelf.name="Yaka Farm / "+label+" / Composants maîtres";shelf.fills=[];shelf.clipsContent=false;
 shelf.setPluginData("yaka-kit",theme);
 try {
 let y=0;
 for(const group of [...new Set(components.map(c=>c.group))]){
  const items=components.filter(c=>c.group===group);
  let x=0,rowHeight=0,groupHeight=0;
  const setFrame=figma.createFrame(); shelf.appendChild(setFrame);setFrame.name=group;setFrame.fills=[];setFrame.clipsContent=false;
  for(const spec of items){
   if(x+spec.w>1140 && x>0){x=0;groupHeight+=rowHeight+16;rowHeight=0;}
   const c=figma.createComponent();setFrame.appendChild(c);c.name=spec.properties;
   c.resize(spec.w,spec.h);skin(c,spec);
   for(const child of spec.children){
    const node=await draw(c,child);
    if(child.type==="text"){
     const id=c.addComponentProperty(child.name,"TEXT",child.value);
     node.componentPropertyReferences={characters:id};
    }
   }
   if(spec.auto){
    c.layoutMode="HORIZONTAL";c.primaryAxisSizingMode="FIXED";c.counterAxisSizingMode="FIXED";
    c.paddingLeft=16;c.paddingRight=12;c.counterAxisAlignItems="CENTER";
   }
   c.x=x;c.y=groupHeight;masters[spec.key]=c;
   x+=spec.w+16;rowHeight=Math.max(rowHeight,spec.h);
  }
  if(items.length>1){
   const set=figma.combineAsVariants(items.map(c=>masters[c.key]),setFrame);set.name=group;
  } else masters[items[0].key].name=group;
  setFrame.resize(1160,groupHeight+rowHeight+24);setFrame.y=y;y+=setFrame.height+28;
 }
 shelf.resize(1160,y);
 shelf.x=startX+2500;shelf.y=0;
 const placements=[[0,0],[0,1530],[1200,0],[1200,880],[2500,0],[2500,780]];
 shelf.x=startX+3750;
 const exported=[];
 for(const [i,spec] of boards.entries()){
  const item=await draw(page,spec);item.name=label+" / "+item.name;item.x=startX+placements[i][0];item.y=placements[i][1];exported.push(item);
 }
 page.selection=exported;figma.viewport.scrollAndZoomIntoView([exported[0],exported[2]]);
 const notices = [];
 if (!Object.keys(yakaIcons).length) notices.push("Icônes à préparer avec node preparer-icones.cjs.");
 if (fontFallbacks.length) notices.push("Polices de secours : "+fontFallbacks.join(", ")+".");
 figma.closePlugin(["Kit Yaka Farm "+label+" créé.",...notices].join(" "));
 } catch(error){figma.closePlugin("Création interrompue : "+error.message);}
}
build().catch(error=>figma.closePlugin("Impossible de créer le kit : "+error.message));
