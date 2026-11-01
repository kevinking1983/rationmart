import { assert, assertEquals } from "jsr:@std/assert@1.0.14";

import { NameLabels } from "./names.ts";

const RIDERS = { title: "By rider", columns: ["Rider", "Delivered"], names: [{ column: 0, as: "Rider" }], rows: [["Ravi Kumar", 9], ["Sita Devi", 4], ["Ravi Kumar", 2], ["", 1]] };

Deno.test("names in a marked column become labels, the same name the same label; the mark is not sent", () => {
  const people = new NameLabels();
  assertEquals(people.tables([RIDERS]), [{ title: "By rider", columns: ["Rider", "Delivered"], rows: [["Rider A", 9], ["Rider B", 4], ["Rider A", 2], ["", 1]] }]);
  // Unmarked tables (locations, items) are sent as they are.
  const items = { title: "Items", columns: ["Item", "Units"], rows: [["Toor Dal", 3]] };
  assertEquals(people.tables([items]), [items]);
  // Labels per kind, past Z.
  const many = new NameLabels();
  const labels = Array.from({ length: 28 }, (_, i) => many.label("Rider", `Rider ${i}`));
  assertEquals([labels[0], labels[25], labels[26], labels[27]], ["Rider A", "Rider Z", "Rider AA", "Rider AB"]);
  assertEquals(many.label("Customer", "Asha"), "Customer A");
});

Deno.test("a labelled name is hidden wherever else it is written, and shown again only in what the person sees", () => {
  const people = new NameLabels();
  people.tables([RIDERS]);
  assertEquals(people.hide({ q: "How did ravi kumar do? And Sita Devi's deliveries?", n: 5, list: ["Ravi Kumar was late"] }),
               { q: "How did Rider A do? And Rider B's deliveries?", n: 5, list: ["Rider A was late"] });
  // Part of a longer word is not a name.
  assertEquals(people.hide("Ravi Kumarswamy"), "Ravi Kumarswamy");
  const answer = { answer: "Rider A delivered 9; Rider B 4. Rider C is unknown.", figures: [{ label: "Rider A delivered", value: "9" }], caveats: null };
  assertEquals(people.show(answer), { answer: "Ravi Kumar delivered 9; Sita Devi 4. Rider C is unknown.", figures: [{ label: "Ravi Kumar delivered", value: "9" }], caveats: null });
  // A request with no names changes nothing.
  const none = new NameLabels();
  assertEquals(none.hide("Rider A"), "Rider A");
  assertEquals(none.show("Rider A"), "Rider A");
  // Labels carry no digits, so the figures checks are not affected.
  assert(!/\d/.test(people.label("Rider", "Rider 3f2a")));
});
