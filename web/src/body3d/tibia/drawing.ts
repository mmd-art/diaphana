import { fracturePose, type Section, type TibiaModel } from "./model";

// Only numbers from the atlas and fixed strings enter the SVG shared by the deck and the flat view.
export function tibiaDrawing(model: TibiaModel, time: number) {
  const pose = fracturePose(time), { cut, length } = model;
  const x = (v: number) => Math.round((v - cut.center.x) * 4800 / length) / 10 + 100;
  const y = (v: number) => Math.round((model.part.bounds[1][1] - v) * 4800 / length) / 10 + 14;
  const polygon = (rows: Section[]) => [...rows.map(s => [x(s.left), y(s.y)]), ...rows.slice().reverse().map(s => [x(s.right), y(s.y)])].map(p => p.join(",")).join(" ");
  const dx = model.displacement.x * pose.offset * 480 / length, dy = -model.displacement.y * pose.offset * 480 / length;
  const nail = model.nail.map((v,i) => (i ? "L" : "M") + x(v.x) + " " + y(v.y)).join(" ");
  const screws = model.locks.map((l,i) => {
    const t = pose.locks[i], w = x(l.to.x)-x(l.from.x), sx = x(l.from.x) - (1-t)*w, sy = y(l.from.y);
    return t > 0 ? `<path d="M${sx} ${sy} h${w} M${sx} ${sy-3} v6" fill="none" stroke="#465775" stroke-width="4" stroke-linecap="round"/>` : "";
  }).join("");
  const cutEdge = `<path d="M${x(cut.left)} ${y(cut.y)} H${x(cut.right)}" fill="none" stroke="#c34d48" stroke-width="3"/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="38 0 130 510" role="img" aria-label="Front view of the left tibial shaft">
    <g data-part="left_tibia" stroke="#786c68" fill="#ecdfc6" stroke-width="1.6"><polygon points="${polygon(model.sections.filter(s=>s.y>=cut.y))}"/>${cutEdge}
    <g transform="translate(${dx} ${dy})"><polygon points="${polygon(model.sections.filter(s=>s.y<=cut.y))}"/>${cutEdge}</g></g>
    ${pose.nail>0?`<g data-part="nail"><path d="${nail}" pathLength="1" stroke-dasharray="${pose.nail} 1" fill="none" stroke="#687eaa" stroke-width="8" stroke-linecap="round"/></g>`:""}
    <g data-part="locking_screws">${screws}</g></svg>`;
}
