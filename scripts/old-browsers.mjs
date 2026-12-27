/*
  TVs run browsers that are years behind. The legacy plugin gives them scripts
  they can read, and this gives them styles they can read: a second copy of every
  stylesheet, written without the newer CSS. A few lines in the page's head pick
  the copy, so browsers of today load exactly what they did before.
*/
import postcss from "postcss";
import { transform } from "lightningcss";

const TARGETS = { chrome: 53 << 16, safari: 11 << 16, ios_saf: 11 << 16, firefox: 60 << 16 };
// The window a TV shows a page in. Decides which side of a min() or max() wins.
const SEEN = { width: 1920, height: 1080 };

const isSplit = (character) => character === ",";
export function splitTop(text, at = isSplit) {
  const parts = [""];
  let depth = 0;
  let quote = "";
  for (let i = 0; i < text.length; i += 1) {
    const character = text[i];
    if (character === "\\") { parts[parts.length - 1] += character + (text[i += 1] ?? ""); continue; }
    if (quote) { if (character === quote) quote = ""; } else if (character === '"' || character === "'") quote = character;
    else if (character === "(" || character === "[") depth += 1;
    else if (character === ")" || character === "]") depth -= 1;
    if (!depth && !quote && at(character)) parts.push(""); else parts[parts.length - 1] += character;
  }
  return parts.map((part) => part.trim());
}

const closing = (text, open) => {
  let depth = 0;
  for (let i = open; i < text.length; i += 1) {
    if (text[i] === "(") depth += 1;
    else if (text[i] === ")" && (depth -= 1) === 0) return i;
  }
  return -1;
};

// "a:is(b, c) d" becomes "ab d, ac d".
export function openLists(selector) {
  const found = /(?<!\\):(?:is|where)\(/.exec(selector);
  if (!found) return [selector];
  const open = found.index + found[0].length - 1;
  const end = closing(selector, open);
  if (end < 0) return [selector];
  const [before, after] = [selector.slice(0, found.index), selector.slice(end + 1)];
  return splitTop(selector.slice(open + 1, end)).flatMap((inner) => {
    // A tag name has to come first: ".a:is(b)" is "b.a".
    const joined = /^[a-z*]/i.test(inner) && /[\w\-)\]]$/.test(before) ? before.replace(/([^\s>+~(,]+)$/, (last) => inner + last) : before + inner;
    return openLists(joined + after);
  });
}

const UNITS = { px: 1, rem: 16, em: 16, vw: SEEN.width / 100, vh: SEEN.height / 100, "%": SEEN.width / 100, "": 1 };
function sizeOf(text) {
  const sum = text.replace(/env\([^)]*\)/g, "0").replace(/var\([^)]*\)/g, "0").replace(/calc/g, "")
    .replace(/(\d*\.?\d+)(px|rem|em|vw|vh|%)?/g, (_, value, unit = "") => `(${Number(value) * (UNITS[unit] ?? 1)})`);
  if (!/^[\d\s()+\-*/.e]+$/.test(sum)) return Number.NaN;
  try { return Function(`return (${sum})`)(); } catch { return Number.NaN; }
}

// min(), max() and clamp() as the one side that wins on a TV.
export function settle(value) {
  let text = value.replace(/env\(\s*[\w-]+\s*(?:,\s*([^()]*))?\)/g, (_, other) => other?.trim() || "0px");
  for (let guard = 0; guard < 40; guard += 1) {
    const all = [...text.matchAll(/(?<![\w-])(min|max|clamp)\(/g)];
    const found = all.at(-1);
    if (!found) break;
    const open = found.index + found[0].length - 1;
    const end = closing(text, open);
    if (end < 0) break;
    const sides = splitTop(text.slice(open + 1, end));
    const sized = sides.map((side) => ({ side, size: sizeOf(side) }));
    let won = sized[0];
    if (found[1] === "clamp") { const [low, wish, high] = sized; won = wish.size < low.size ? low : wish.size > high.size ? high : wish; }
    else for (const next of sized) if (Number.isNaN(won.size) || (found[1] === "min" ? next.size < won.size : next.size > won.size)) won = next;
    text = `${text.slice(0, found.index)}${/[+*/]|\s-\s/.test(won.side) && !won.side.startsWith("calc(") ? `calc(${won.side})` : won.side}${text.slice(end + 1)}`;
  }
  return text;
}

const SIDES = { "margin-inline": ["margin-left", "margin-right"], "padding-inline": ["padding-left", "padding-right"], "margin-block": ["margin-top", "margin-bottom"], "padding-block": ["padding-top", "padding-bottom"], "inset-inline": ["left", "right"], "inset-block": ["top", "bottom"] };
const ONE = { "margin-inline-start": "margin-left", "margin-inline-end": "margin-right", "padding-inline-start": "padding-left", "padding-inline-end": "padding-right", "margin-block-start": "margin-top", "margin-block-end": "margin-bottom", "padding-block-start": "padding-top", "padding-block-end": "padding-bottom", "inset-inline-start": "left", "inset-inline-end": "right" };
// One unknown word in a list throws the whole rule away, so these get rules of their own.
const NEWER = /:has\(|:focus-visible|::backdrop|:host|:modal|:popover-open|:user-|::-moz|:-moz|::file-selector|::details-content|::part/;

const words = (value) => splitTop(value, (character) => /\s/.test(character)).filter(Boolean);
const scoped = (name, selector) => (/^(html|:root)\b/.test(selector) ? selector.replace(/^(html|:root)/, `html.${name}`) : `html.${name} ${selector}`);

function unlayer(root) {
  const order = [];
  const layers = new Map();
  const into = (name) => { if (!layers.has(name)) { layers.set(name, []); order.push(name); } return layers.get(name); };
  let count = 0;
  root.each((node) => {
    if (node.type !== "atrule" || node.name !== "layer") return;
    if (!node.nodes) splitTop(node.params).forEach(into);
    else into(node.params || `own-${count += 1}`).push(...node.nodes);
    node.remove();
  });
  root.prepend(order.flatMap((name) => layers.get(name)));
  root.walkAtRules("layer", (node) => { if (node.nodes) node.replaceWith(node.nodes); else node.remove(); });
}

export function oldCss(css) {
  const root = postcss.parse(css);
  unlayer(root);

  // Tailwind's own list of starting values, which it keeps for other browsers.
  root.walkAtRules("supports", (node) => { if (/margin-trim|-moz-orient/.test(node.params)) node.replaceWith(node.nodes); });
  const starts = [];
  root.walkAtRules("property", (node) => { node.walkDecls("initial-value", ({ value }) => starts.push({ prop: node.params, value })); node.remove(); });
  if (starts.length) root.prepend(postcss.rule({ selector: "*, ::before, ::after", nodes: starts.map((start) => postcss.decl(start)) }));

  root.walkAtRules("container", (node) => {
    node.name = "media";
    node.params = node.params.replace(/^[\w-]+\s+(?=\()/, "").replace(/\(width\s*(>=|<=|>|<)\s*([^)]+)\)/g, (_, sign, size) => `(${sign.startsWith(">") ? "min" : "max"}-width: ${size})`);
  });

  root.walkRules((rule) => {
    if (/keyframes$/.test(rule.parent?.name || "")) return;
    const selectors = splitTop(rule.selector).flatMap(openLists).map((selector) => selector.replace(/:not\(([^()]*(?:\([^()]*\)[^()]*)*)\)/g, (whole, inner) => { const parts = splitTop(inner); return parts.length > 1 ? parts.map((part) => `:not(${part})`).join("") : whole; }));
    const plain = selectors.filter((selector) => !NEWER.test(selector));
    const newer = selectors.filter((selector) => NEWER.test(selector));
    if (plain.length && newer.length) { newer.forEach((selector) => rule.after(rule.clone({ selector }))); rule.selector = plain.join(", "); } else rule.selector = selectors.join(", ");
  });

  root.walkDecls((decl) => {
    if (/(?:cq[whib]|cqmin|cqmax|[dsl]v[hw])\b/.test(decl.value)) decl.value = decl.value.replace(/(\d)(?:cqw|cqi|[dsl]vw)\b/g, "$1vw").replace(/(\d)(?:cqh|cqb|[dsl]vh)\b/g, "$1vh").replace(/(\d)cqmin\b/g, "$1vmin").replace(/(\d)cqmax\b/g, "$1vmax");
    if (/(?<![\w-])(?:min|max|clamp|env)\(/.test(decl.value) && !/^grid-/.test(decl.prop)) {
      const settled = settle(decl.value);
      // With a variable inside, an old browser only finds out too late to fall back.
      if (decl.prop.startsWith("--") || decl.value.includes("var(")) decl.value = settled; else if (settled !== decl.value) decl.cloneBefore({ value: settled });
    }
    if (decl.prop === "overflow" && decl.value === "clip") decl.cloneBefore({ value: "hidden" });
    if (ONE[decl.prop]) decl.prop = ONE[decl.prop];
    else if (SIDES[decl.prop]) { const [first, second = first] = words(decl.value); const [one, two] = SIDES[decl.prop]; decl.cloneBefore({ prop: one, value: first }); decl.cloneBefore({ prop: two, value: second }); decl.remove(); }
  });

  // Space between things in a row, and boxes that keep their shape, for browsers with neither.
  root.walkRules((rule) => {
    if (/keyframes$/.test(rule.parent?.name || "") || /^html\.no-/.test(rule.selector)) return;
    const own = {};
    rule.each((node) => { if (node.type === "decl") own[node.prop] = node.value; });
    const each = (name, tail) => splitTop(rule.selector).filter((selector) => !/::(?:before|after)|:has\(/.test(selector)).map((selector) => scoped(name, selector) + tail).join(", ");
    const gap = own.gap || own["column-gap"] || own["row-gap"];
    if (gap && /flex$/.test(own.display || "") && !/^0(px)?$/.test(gap)) {
      const [row, column = row] = words(own.gap || gap);
      const down = /column/.test(own["flex-direction"] || own["flex-flow"] || "");
      const selector = each("no-gap", " > * + *");
      if (selector) rule.after(postcss.rule({ selector, nodes: [postcss.decl({ prop: down ? "margin-top" : "margin-left", value: settle(down ? row : column) })] }));
    }
    const shape = own["aspect-ratio"];
    if (shape && !/(?:img|canvas|video|iframe)(?:[.:[][^\s]*)?$/.test(rule.selector)) {
      const plain = /^[\d./\s]+$/.test(shape.replace("!important", ""));
      const [across, up = 1] = plain ? shape.split("/").map(Number) : [16, 9];
      const one = /^var\(--[\w-]+\)$/.test(shape) && `calc(100% / ${shape})`;
      const selector = each("no-ratio", "::before");
      const auto = /auto/.test(shape);
      if (selector) rule.after(postcss.rule({ selector, nodes: auto ? [postcss.decl({ prop: "display", value: "none" })] : [postcss.decl({ prop: "content", value: '""' }), postcss.decl({ prop: "display", value: "block" }), postcss.decl({ prop: "padding-top", value: one || `${Number(((up / across) * 100).toFixed(3))}%` })] }));
      // The box now has its height from that filler, so the picture lies over it.
      if (selector && !auto) rule.after(postcss.rule({ selector: `${each("no-ratio", " > img")}, ${each("no-ratio", " > .af-art")}`, nodes: [["position", "absolute"], ["top", "0"], ["left", "0"]].map(([prop, value]) => postcss.decl({ prop, value })) }));
    }
  });

  // Their queries are settled above. Newer browsers in this group would still shrink a box for the name alone.
  root.walkDecls(/^container(?:-type|-name)?$/, (decl) => { decl.remove(); });
  root.walkDecls(/^overflow(?:-x|-y)?$/, (decl) => { decl.value = decl.value.replace(/\bclip\b/g, "hidden"); });

  return transform({ filename: "old.css", code: Buffer.from(root.toString()), minify: true, targets: TARGETS, errorRecovery: true }).code.toString();
}

// Small stand-ins for what the script fills leave out, because it belongs to the page and not to the language.
const FILL = `if(!w.BigInt)w.BigInt=Number;if(!w.WeakRef)w.WeakRef=function(t){this.deref=function(){return t}};if(!w.FinalizationRegistry)w.FinalizationRegistry=function(){this.register=this.unregister=function(){}};var E=w.Element&&Element.prototype;`
  + `if(!w.ResizeObserver){w.ResizeObserver=function(c){this.c=c;this.l=[];var m=this;this.t=setInterval(function(){m.k()},250)};w.ResizeObserver.prototype={observe:function(n){this.l.push({n:n,w:-1,h:-1});var m=this;setTimeout(function(){m.k()},0)},unobserve:function(n){this.l=this.l.filter(function(i){return i.n!==n})},disconnect:function(){this.l=[];clearInterval(this.t)},k:function(){var o=[];this.l.forEach(function(i){var b=i.n.getBoundingClientRect(),x=i.n.clientWidth||b.width,y=i.n.clientHeight||b.height;if(x!==i.w||y!==i.h){i.w=x;i.h=y;var z=[{inlineSize:x,blockSize:y}];o.push({target:i.n,contentRect:{x:0,y:0,top:0,left:0,width:x,height:y,right:x,bottom:y},contentBoxSize:z,borderBoxSize:z,devicePixelContentBoxSize:z})}});if(o.length)this.c(o,this)}}}`
  + `if(!w.AbortController){w.AbortController=function(){var l=[],g={aborted:false,addEventListener:function(_,f){l.push(f)},removeEventListener:function(_,f){l=l.filter(function(i){return i!==f})}};this.signal=g;this.abort=function(){if(g.aborted)return;g.aborted=true;l.forEach(function(f){f({type:"abort"})})}}}`
  + `if(E&&!E.replaceChildren)E.replaceChildren=function(){while(this.firstChild)this.removeChild(this.firstChild);this.append.apply(this,arguments)};if(E&&!E.toggleAttribute)E.toggleAttribute=function(n,o){var h=o===undefined?!this.hasAttribute(n):o;if(h)this.setAttribute(n,"");else this.removeAttribute(n);return h};if(E&&!E.getAnimations)E.getAnimations=function(){return[]};if(E&&!E.animate)E.animate=function(k,o){var l=k&&k.length?k[k.length-1]:{},m=this;for(var p in l)if(p!=="offset"&&p!=="easing")m.style[p]=l[p];return{cancel:function(){},finish:function(){},pause:function(){},play:function(){},commitStyles:function(){},addEventListener:function(_,f){setTimeout(f,0)},removeEventListener:function(){},finished:Promise.resolve(),playState:"finished",currentTime:0,set onfinish(f){if(f)setTimeout(f,0)}}};`;

// Runs first in the page. Written for the oldest of them.
export const PICK = `!function(w,d){var r=d.documentElement,s=w.CSS&&CSS.supports;if(w.CSSLayerBlockRule&&s&&CSS.supports("color","color-mix(in srgb,red,red)"))return;`
  + `var n=" is-old",t=d.createElement("div");t.style.cssText="position:absolute;visibility:hidden;display:flex;flex-direction:column;row-gap:1px";t.appendChild(d.createElement("i"));t.appendChild(d.createElement("i"));r.appendChild(t);if(t.scrollHeight!==1)n+=" no-gap";r.removeChild(t);`
  + `if(!s||!CSS.supports("aspect-ratio","1/1"))n+=" no-ratio";r.className+=n;`
  + FILL
  + `function f(l){var h=l.getAttribute&&l.getAttribute("href");if(h&&l.tagName==="LINK"&&/stylesheet|preload/.test(l.rel)&&/^(\\.|\\/assets\\/).*\\.css$/.test(h)&&!/\\.old\\.css$/.test(h))l.setAttribute("href",h.replace(/\\.css$/,".old.css"))}`
  + `function a(){for(var l=d.getElementsByTagName("link"),i=0;i<l.length;i++)f(l[i])}a();if(w.MutationObserver)new MutationObserver(a).observe(r,{childList:true,subtree:true});d.addEventListener("DOMContentLoaded",a)}(window,document)`;

// Styles that the old bundles carry as text inside their script.
const CARRIED = /(createElement\(["'`]style["'`]\)\)?\.textContent\s*=\s*)("(?:[^"\\]|\\[^])*"|'(?:[^'\\]|\\[^])*'|`(?:[^`\\]|\\[^])*`)/g;
export const oldText = (code) => code.replace(CARRIED, (_, start, text) => start + JSON.stringify(oldCss(Function(`return ${text}`)())));

// Whole numbers written as "44n" stop a script from being read at all before 2018.
export function oldNumbers(code, tree) {
  const found = [];
  const visit = (node) => {
    if (!node || typeof node !== "object") return;
    if (Array.isArray(node)) { node.forEach(visit); return; }
    if (node.type === "Literal" && node.bigint != null) found.push(node);
    for (const key of Object.keys(node)) if (key !== "type" && node[key] && typeof node[key] === "object") visit(node[key]);
  };
  visit(tree);
  return found.sort((a, b) => b.start - a.start).reduce((text, { start, end, bigint }) => `${text.slice(0, start)}BigInt("${bigint}")${text.slice(end)}`, code);
}

export function oldBrowsers() {
  return {
    name: "filzy-old-browsers",
    apply: "build",
    enforce: "post",
    transformIndexHtml: { order: "post", handler: () => [{ tag: "script", children: PICK, injectTo: "head-prepend" }] },
    generateBundle: {
      order: "post",
      handler(_, bundle) {
        for (const item of Object.values(bundle)) {
          if (item.type === "asset" && item.fileName.endsWith(".css") && !item.fileName.endsWith(".old.css")) this.emitFile({ type: "asset", fileName: item.fileName.replace(/\.css$/, ".old.css"), source: oldCss(String(item.source)) });
          if (item.type === "chunk" && item.fileName.includes("-legacy")) { item.code = oldText(item.code); if (/\b\d+n\b/.test(item.code)) item.code = oldNumbers(item.code, this.parse(item.code)); }
        }
      },
    },
  };
}
