import type { RecommendedCard } from "@/lib/agent/tools";

const SPICE = ["no spice", "mild", "medium", "hot"];

export function ItemCard({ item }: { item: RecommendedCard }) {
  return (
    <div className="card">
      <h4>{item.name}</h4>
      <div className="ar">{item.nameAr}</div>
      <div className="meta">{item.priceSar} SAR · {SPICE[item.spice]} · {item.diet === "none" ? "contains meat/fish" : item.diet}</div>
      <p>{item.reason}</p>
    </div>
  );
}
