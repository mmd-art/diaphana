import { describe, expect, it } from "vitest";
import kneeDrawing from "../../../samples/knee-labelled.svg?raw";
import { boardFrom } from "./api";
import { actionFor, boardOfAnswer, boardOfTopic, capBoard, capDeck, chaptersOfTreatment, MAX_ASKED, MAX_QUESTIONS, MAX_SLIDES, MAX_STEPS, presentationsOf, partsOnDrawing, sentencesOf, stepParts } from "./board";
import type { Played, Step } from "./treatment";
import { SAMPLE_SCRIPT } from "./sample";
import { EMPTY_VISIT, diagnosisOf, findingsOf, sampleAnswer, suggestionsFor, transcriptOf, whatIs, type Asked, type Visit } from "./visit";

const bubbles = SAMPLE_SCRIPT.map((l, id) => ({ id, ...l }));
const said: Visit = { ...EMPTY_VISIT, bubbles, findings: findingsOf(transcriptOf(bubbles)) };
const ACL = "anterior_cruciate_ligament";
const answer = (over: Partial<Asked>): Asked => ({ question: "Will it heal by itself?", head: "Head", body: "One. Two.", askDoctor: false, sample: false, lookAt: [], board: null, sources: [], ...over });

describe("sentences", () => {
  it("keeps each sentence whole, with its closing mark and quote", () => {
    expect(sentencesOf("It is torn. Will it heal?  \"It keeps the shin in place.\" No dot")).toEqual(["It is torn.", "Will it heal?", "\"It keeps the shin in place.\"", "No dot"]);
    expect(sentencesOf("  ")).toEqual([]);
  });
});

describe("the board of an answer", () => {
  it("draws the route's own steps, with the structures each is about", () => {
    const board = boardOfAnswer(answer({ lookAt: [ACL], board: { headline: "Your ACL", steps: [{ text: "It is a band.", partIds: [ACL] }, { text: "It is torn.", partIds: ["tibia", "not_a_part"] }] } }), "k");
    expect(board).toMatchObject({ key: "k", title: "Will it heal by itself?", headline: "Your ACL", source: "answer", askDoctor: false });
    expect(board.steps).toEqual([{ text: "It is a band.", partIds: [ACL] }, { text: "It is torn.", partIds: ["tibia"] }]);
    expect(board.partIds).toEqual([ACL, "tibia"]);
  });

  it("splits the answer into its sentences when the route drew no board, and never writes one of its own", () => {
    const body = "One. Two. Three. Four. Five.";
    const board = boardOfAnswer(answer({ body }), "k");
    expect(board.headline).toBe("Head");
    expect(board.steps.map((s) => s.text)).toEqual(["One.", "Two.", "Three.", "Four. Five."]);
    expect(board.steps).toHaveLength(MAX_STEPS);
    expect(board.steps.map((s) => s.text).join(" ")).toBe(body);
  });

  it("draws an answer beyond the visit from the model's own sentences, a box each, and asks the doctor", () => {
    const board = boardOfAnswer(answer({ askDoctor: true, body: "The visit does not say. Many people return to sport after rehab. Ask your doctor when.", board: { headline: "x", steps: [{ text: "Not drawn.", partIds: [] }, { text: "Not drawn.", partIds: [] }] } }), "k");
    expect(board.steps.map((s) => s.text)).toEqual(["The visit does not say.", "Many people return to sport after rehab.", "Ask your doctor when."]);
    expect(board).toMatchObject({ askDoctor: true, source: "answer" });
  });

  it("says when the words are a sample: the doctor's own sentences", () => {
    const board = boardOfAnswer(sampleAnswer("What is the ACL?", said), "k");
    expect(board).toMatchObject({ source: "sample", partIds: [ACL], headline: "Your doctor said" });
    // Every sentence of the sample doctor that names the ACL, in the doctor's own words.
    expect(board.steps.map((s) => s.text)).toEqual([2, 7, 8].map((i) => `"${SAMPLE_SCRIPT[i].text}"`));
  });
});

describe("the board of a topic", () => {
  const topic = { key: "t", title: "What the ACL is", said: "It is a band. It keeps the shin bone in place.", partIds: [ACL], from: 8, to: 15 };

  it("draws the summary's restatement, or the doctor's own words when there is no summary", () => {
    expect(boardOfTopic(topic, bubbles.slice(2, 4), "summary", "k")).toMatchObject({ title: "What the ACL is", headline: "What the ACL is", source: "summary", steps: [{ text: "It is a band." }, { text: "It keeps the shin bone in place." }], partIds: [ACL] });
    const own = boardOfTopic(topic, bubbles.slice(2, 4), "doctor", "k");
    expect(own.source).toBe("doctor");
    expect(own.steps.map((s) => s.text)).toEqual(bubbles.slice(2, 4).map((b) => `"${b.text}"`));
  });
});

describe("the route's board", () => {
  it("is read defensively, and is no board with fewer than two usable steps", () => {
    expect(boardFrom({ headline: "H", steps: [{ text: " a  b ", partIds: [ACL, 3] }, { text: "c" }, { text: "" }, null] })).toEqual({ headline: "H", steps: [{ text: "a b", partIds: [ACL] }, { text: "c", partIds: [] }] });
    expect(boardFrom({ headline: "H", steps: [{ text: "only one" }] })).toBeNull();
    expect(boardFrom(undefined)).toBeNull();
  });
});

describe("the knee drawing", () => {
  it("shows the structures a board can circle, under the drawing's own names", () => {
    const parts = partsOnDrawing(kneeDrawing);
    expect(parts.get(ACL)).toEqual(["anterior-cruciate-ligament"]);
    expect(parts.get("femur")).toEqual(["femur"]);
    expect(parts.has("vastus_lateralis_muscle")).toBe(false);
  });
});

describe("where the patient starts", () => {
  it("offers questions built from what the visit marked, and drops one that was asked", () => {
    expect(suggestionsFor(said)).toEqual(["What is the anterior cruciate ligament?", "Will it heal by itself?", "What happens next?"]);
    expect(suggestionsFor({ ...said, asked: [sampleAnswer("What happens next?", said)] })).toEqual(["What is the anterior cruciate ligament?", "Will it heal by itself?"]);
    expect(suggestionsFor({ ...said, findings: [] })).toEqual(["What happens next?"]);
    expect(suggestionsFor(EMPTY_VISIT)).toEqual([]);
  });

  it("asks about a tapped structure by its own name", () => {
    expect(whatIs("Medial meniscus")).toBe("What is the medial meniscus?");
    expect(whatIs("L4-L5 disc")).toBe("What is the L4-L5 disc?");
  });

  it("looks up the problem the doctor named, in the doctor's words, or nothing", () => {
    expect(diagnosisOf(said)).toBe("Anterior cruciate ligament");
    expect(diagnosisOf({ ...said, findings: findingsOf(transcriptOf(bubbles), [{ id: ACL, kind: "damaged", note: "complete tear" }]) })).toBe("Anterior cruciate ligament, complete tear");
    expect(diagnosisOf(EMPTY_VISIT)).toBe("");
  });
});

describe("what the 3D does while a box is told", () => {
  const step = (text: string, partIds: string[] = []) => ({ text, partIds });

  it("plays a movement only when the box's own words call for it", () => {
    expect(actionFor(step("It keeps the shin bone from sliding forward.", [ACL, "tibia"])).motion).toBe("anterior-drawer");
    expect(actionFor(step("Without it the knee can give way when you turn.")).motion).toBe("anterior-drawer");
    expect(actionFor(step("The meniscus is a cushion that takes the load.", ["medial_meniscus"])).motion).toBe("meniscus-load");
    expect(actionFor(step("It takes the load.", ["lateral_meniscus"])).motion).toBe("meniscus-load");
    expect(actionFor(step("The knee bends and straightens here.")).motion).toBe("knee-bend");
    // A structure alone moves nothing, and neither does load without a meniscus.
    expect(actionFor(step("The ACL is a band inside the knee.", [ACL])).motion).toBeNull();
    expect(actionFor(step("The bone takes the load.", ["tibia"])).motion).toBeNull();
  });

  it("shows the damaged structure as it is or as a healthy one looks, by the same words", () => {
    expect(actionFor(step("In your left knee it is completely torn.", [ACL])).compare).toBe("yours");
    expect(actionFor(step("A healthy ligament is one tight band.")).compare).toBe("healthy");
    expect(actionFor(step("Yours is torn; a healthy one is not.")).compare).toBe("yours");
    expect(actionFor(step("The ACL is a band inside the knee.")).compare).toBeNull();
  });

  it("shows a box's own structures, or the board's when the box names none", () => {
    const board = boardOfAnswer(answer({ lookAt: [ACL], board: { headline: "H", steps: [{ text: "One.", partIds: ["tibia"] }, { text: "Two.", partIds: [] }] } }), "k");
    expect(stepParts(board, 0)).toEqual(["tibia"]);
    expect(stepParts(board, 1)).toEqual([ACL, "tibia"]);
  });
});

describe("the deck as presentations", () => {
  const turn = (kind: string, n: number, key: string) => ({ kind, key, explainer: { key, title: "", headline: "", steps: Array.from({ length: n }, (_, i) => ({ text: `${key}${i}.`, partIds: [`p${i}`] })), partIds: [], source: "answer" as const, askDoctor: false } });
  const ranges = (p: { slides: { turn: { key: string }; from: number; to: number }[] }) => p.slides.map((s) => `${s.turn.key}${s.from}-${s.to}`);

  it("keeps the visit, its treatment and the newest questions; the oldest question goes first", () => {
    const asked = Array.from({ length: MAX_QUESTIONS + 2 }, (_, i) => turn("asked", 2, `q${i + 1}`));
    expect(capDeck([turn("visit", 3, "v"), turn("treatment", 4, "t"), ...asked]).map((t) => t.key)).toEqual(["v", "t", "q3", "q4", "q5"]);
    const short = [turn("visit", 3, "v"), turn("asked", 3, "q1")];
    expect(capDeck(short)).toEqual(short);
  });

  it("tells the visit and its treatment as one presentation, a box a slide, as many as it has to say", () => {
    const [main, ...rest] = presentationsOf([turn("visit", 3, "v"), turn("treatment", 2, "b"), turn("treatment", 3, "o"), turn("treatment", 2, "a")]);
    expect(rest).toEqual([]);
    expect(main.main).toBe(true);
    expect(ranges(main)).toEqual(["v0-0", "v1-1", "v2-2", "b0-0", "b1-1", "o0-0", "o1-1", "o2-2", "a0-0", "a1-1"]);
  });

  it("puts two boxes on a slide only past the ten, the neighbours of one sheet with the least to say, and leaves no box out", () => {
    const long = [turn("visit", 3, "v"), turn("treatment", 2, "b"), turn("treatment", 5, "o"), turn("treatment", 2, "a")];
    // The shortest neighbours: two boxes of the operation, then two of the visit.
    long[2].explainer.steps[1].text = "x.";
    long[0].explainer.steps[0].text = "y.";
    const [main] = presentationsOf(long);
    expect(main.slides).toHaveLength(MAX_SLIDES);
    expect(ranges(main)).toEqual(["v0-1", "v2-2", "b0-0", "b1-1", "o0-1", "o2-2", "o3-3", "o4-4", "a0-0", "a1-1"]);
    expect(main.slides.reduce((n, s) => n + s.to - s.from + 1, 0)).toBe(12);
    // Two sheets are never told on one slide: a deck of many one-box sheets stays as long as it is.
    expect(presentationsOf(Array.from({ length: 12 }, (_, i) => turn("treatment", 1, `t${i}`)))[0].slides).toHaveLength(12);
  });

  it("makes every question a presentation of its own, a box a slide, counted from its own first", () => {
    const all = presentationsOf([turn("visit", 3, "v"), turn("asked", 3, "q1"), turn("asked", 2, "q2")]);
    expect(all.map((p) => [p.key, p.main])).toEqual([["main", true], ["q1", false], ["q2", false]]);
    expect(ranges(all[1])).toEqual(["q10-0", "q11-1", "q12-2"]);
    expect(presentationsOf([turn("asked", 1, "q")]).map((p) => p.key)).toEqual(["q"]);
  });

  it("tells an answer in at most three slides and leaves no sentence out", () => {
    const long = capBoard(turn("asked", 5, "q").explainer);
    expect(long.steps).toHaveLength(MAX_ASKED);
    expect(long.steps[2]).toEqual({ text: "q2. q3. q4.", partIds: ["p2", "p3", "p4"] });
    const short = turn("asked", 2, "q").explainer;
    expect(capBoard(short)).toBe(short);
  });
});

describe("the treatment as sheets of the deck", () => {
  const claim = { id: "c", publisher: "P", title: "T", year: 2025, url: "https://example.org/p", quote: "q" };
  const step = (id: string, does: string[], partIds: string[] = []): Step => ({ id, text: `${id}.`, partIds, actions: does.map((d) => ({ do: d })), claims: [claim], variant: null, varies: null });
  const played = (steps: Step[]): Played => ({ id: "t", kind: "surgical", title: "ACL reconstruction", summary: "", reviewed: false, steps, tradeoffs: [] });
  const operation = played([step("why", ["focus", "mark"], [ACL]), step("keyhole", ["fade", "focus"]), step("look", ["mark", "mark"]), step("harvest", ["mark", "move"]), step("fold", ["caption"]), step("clear", ["fade"], [ACL]), step("tunnels", ["add_pin", "add_pin"], ["femur", "tibia"]), step("graft", ["add_tube"]), step("fix", ["add_pin"]), step("close", ["show"]), step("heals", ["mark", "flex"])]);

  it("tells an operation before, during and after, in the script's own words and order", () => {
    const sheets = chaptersOfTreatment(operation, "k");
    expect(sheets.map((c) => c.explainer.title)).toEqual(["Before the operation", "The operation", "After the operation"]);
    expect(sheets.map((c) => c.explainer.steps.map((s) => s.text))).toEqual([["why.", "keyhole."], ["harvest.", "clear.", "tunnels.", "graft.", "fix."], ["close.", "heals."]]);
    expect(sheets.every((c) => c.explainer.headline === "ACL reconstruction")).toBe(true);
    expect(new Set(sheets.map((c) => c.explainer.key)).size).toBe(3);
  });

  it("knows which step of the script each slide is, and leaves out the steps that only point or remark", () => {
    const sheets = chaptersOfTreatment(operation, "k");
    expect(sheets.map((c) => c.at)).toEqual([[0, 1], [3, 5, 6, 7, 8], [9, 10]]);
    expect(sheets[1].explainer.steps[2].partIds).toEqual(["femur", "tibia"]);
  });

  it("tells a treatment that puts nothing into the knee four steps a sheet, and an empty one not at all", () => {
    const rehab = played(["a", "b", "c", "d", "e", "f"].map((id) => step(id, ["flex"])));
    expect(chaptersOfTreatment(rehab, "k").map((c) => c.at)).toEqual([[0, 1, 2, 3], [4, 5]]);
    expect(chaptersOfTreatment(rehab, "k")[0].explainer.title).toBe("Your treatment");
    expect(chaptersOfTreatment(played([]), "k")).toEqual([]);
  });
});

describe("the visit's own deck", () => {
  it("keeps what was mentioned outside the visit's region as its last slide, however long the visit (D-038)", async () => {
    const { boardOfVisit, MAX_STEPS } = await import("./board");
    const topic = (key: string) => ({ key, title: key, said: `Said ${key}.`, partIds: [], from: null, to: null });
    const board = boardOfVisit({ source: "summary", blocks: [], forDoctor: [], topics: [topic("section-0"), topic("section-1"), topic("section-2"), topic("section-3"), topic("elsewhere")] }, "visit");
    expect(board?.steps).toHaveLength(MAX_STEPS);
    expect(board?.steps[MAX_STEPS - 1].text).toBe("Said elsewhere.");
  });
});
