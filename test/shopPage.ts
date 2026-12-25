/** A made-up page of the shop, compiled as the game does, and a small package of the game with it. */
import { encodeKv3, type Kv3Value, TAG } from "../src/core/kv3.ts";
import { encodeVpk, LAYOUT as SHOP_PAGE, NEEDED } from "../src/core/modPackage.ts";

type Node = { eType: string; name?: string; children?: Node[] };
const text = (value: string): Kv3Value => ({ tag: TAG.string, value });
const object = (value: [string, Kv3Value][]): Kv3Value => ({ tag: TAG.object, value });
function toKv3({ eType, name, children = [] }: Node): Kv3Value {
  const fields: [string, Kv3Value][] = [["eType", text(eType)]];
  if (name !== undefined) fields.push(["name", text(name)]);
  const [first, ...others] = children.map(toKv3);
  if (first)
    fields.push(others.length ? ["vecChildren", { tag: TAG.array, value: [first, ...others] }] : ["child", first]);
  return object(fields);
}

export function compiled(root: Node): Buffer {
  const tree = encodeKv3({
    format: Buffer.alloc(16, 5),
    root: object([["m_AST", object([["m_pRoot", toKv3(root)]])]]),
  });
  const header = Buffer.alloc(40);
  [40 + tree.length, 0, 8, 2].forEach((value, index) => header.writeUInt32LE(value, index * 4));
  header.write("RED2", 16);
  header.write("LaCo", 28);
  header.writeUInt32LE(8, 32);
  header.writeUInt32LE(tree.length, 36);
  return Buffer.concat([header, tree]);
}

export const attribute = (name: string, value: string, eType = "PANEL_ATTRIBUTE_VALUE"): Node => ({
  ...{ eType: "PANEL_ATTRIBUTE", name },
  children: [{ eType, name: value }],
});
/** The parts that the script needs. The page of the game has them too. */
const PARTS: [string, string][] = [
  ...NEEDED.ids.map((id): [string, string] => ["id", id]),
  ...NEEDED.classes.map((name): [string, string] => ["class", `Small ${name}`]),
  ...NEEDED.events.map((name): [string, string] => ["onactivate", `${name}();`]),
];
export const PAGE: Node = {
  eType: "ROOT",
  children: [
    {
      eType: "STYLES",
      children: [{ eType: "INCLUDE", children: [{ eType: "REFERENCE_COMPILED", name: "panorama/styles/a.vcss" }] }],
    },
    {
      ...{ eType: "PANEL", name: "Panel" },
      children: [
        attribute("id", 'A "page" & <more>'),
        { eType: "PANEL", name: "Image", children: [attribute("src", "panorama/a.vsvg", "REFERENCE_PASSTHROUGH")] },
        ...PARTS.map(([name, value]) => ({ eType: "PANEL", name: "Label", children: [attribute(name, value)] })),
      ],
    },
  ],
};
export const LAYOUT = `<root>
\t<styles>
\t\t<include src="s2r://panorama/styles/a.vcss" />
\t</styles>
\t<Panel id="A &quot;page&quot; &amp; &lt;more&gt;">
\t\t<Image src="s2r://panorama/a.vsvg" />
${PARTS.map(([name, value]) => `\t\t<Label ${name}="${value}" />\n`).join("")}\t</Panel>
</root>
`;

const page = compiled(PAGE);
/** A small package of the game with a page of the shop. */
export const shopOf = (data: Buffer): Buffer => encodeVpk([{ path: SHOP_PAGE, data }]);
/** The same page without one of the parts that the script needs. */
export const NEW_SHOP = shopOf(compiled({ ...PAGE, children: PAGE.children?.slice(0, 1) ?? [] }));
export const SHOP = { bytes: shopOf(page), page };
