import { createHash } from "node:crypto";
import raw from "./menu.json";
import { Menu, type MenuItem } from "./schema";

export const menu: MenuItem[] = Menu.parse(raw);

export const menuHash = createHash("sha256").update(JSON.stringify(raw)).digest("hex").slice(0, 12);

const byId = new Map(menu.map((item) => [item.id, item]));

export function getItem(id: string): MenuItem | undefined {
  return byId.get(id);
}
