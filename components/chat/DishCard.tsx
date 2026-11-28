import type { RecommendedCard } from "@/lib/agent/tools";
import type { Category } from "@/lib/menu/schema";
import { cn } from "@/lib/utils";

const PLACEHOLDER: Record<Category, { from: string; to: string; icon: string }> = {
  starter: { from: "#f4c27a", to: "#d9772b", icon: "🥙" },
  main: { from: "#d9643a", to: "#8a2f1c", icon: "🍛" },
  side: { from: "#b9cf9a", to: "#6e8a4c", icon: "🥗" },
  dessert: { from: "#f3b6c4", to: "#b85b7a", icon: "🍮" },
};

const DIET: Record<string, { label: string; className: string }> = {
  vegan: { label: "vegan", className: "bg-emerald-50 text-emerald-800" },
  vegetarian: { label: "vegetarian", className: "bg-lime-50 text-lime-800" },
  pescatarian: { label: "pescatarian", className: "bg-sky-50 text-sky-800" },
  none: { label: "meat/fish", className: "bg-orange-50 text-orange-900" },
};

function SpiceMeter({ level }: { level: number }) {
  return (
    <span className="text-xs tracking-tighter" role="img" aria-label={`Spice ${level} of 3`}>
      {[1, 2, 3].map((i) => <span key={i} className={i <= level ? "" : "opacity-25 grayscale"}>🌶</span>)}
    </span>
  );
}

export function DishCard({ card }: { card: RecommendedCard }) {
  const ph = PLACEHOLDER[card.category] ?? PLACEHOLDER.main;
  const diet = DIET[card.diet] ?? DIET.none;
  const fits = card.fits ?? [];
  return (
    <article className="flex w-[220px] shrink-0 snap-start flex-col overflow-hidden rounded-2xl border bg-card shadow-sm">
      <div className="relative h-24" style={card.image ? undefined : { backgroundImage: `linear-gradient(135deg, ${ph.from}, ${ph.to})` }}>
        {card.image
          ? <img src={card.image} alt={card.name} loading="lazy" className="size-full object-cover" />
          : <div className="flex size-full items-center justify-center text-4xl" aria-hidden>{ph.icon}</div>}
        <span className="absolute right-2 bottom-2 rounded-full bg-white/95 px-2 py-0.5 text-xs font-bold text-foreground shadow-sm">
          {card.priceSar} SAR
        </span>
      </div>
      <div className="space-y-1 px-3 pt-2 pb-2">
        <h4 className="leading-tight font-semibold">{card.name}</h4>
        <div dir="rtl" lang="ar" className="text-xs text-muted-foreground">{card.nameAr}</div>
        <div className="flex items-center gap-2 pt-1">
          <span className={cn("rounded-full px-2 py-0.5 text-[11px]", diet.className)}>{diet.label}</span>
          <SpiceMeter level={card.spice} />
        </div>
      </div>
      <div className="mt-auto border-t border-dashed bg-secondary/60 px-3 py-2 text-xs">
        <div className="mb-0.5 text-[10px] font-semibold tracking-wide text-primary uppercase">Why it fits you</div>
        <p className="text-foreground/80">{card.reason}</p>
        {fits.length > 0 && (
          <ul className="mt-1.5 flex flex-wrap gap-x-2 gap-y-0.5">
            {fits.map((f) => (
              <li key={f.label} className={f.ok ? "text-emerald-700" : "text-amber-700"}>{f.ok ? "✓" : "⚠"} {f.label}</li>
            ))}
          </ul>
        )}
      </div>
    </article>
  );
}

export function DishRow({ cards }: { cards: RecommendedCard[] }) {
  return (
    <div className="-mx-1 flex snap-x snap-mandatory gap-3 overflow-x-auto px-1 pb-2">
      {cards.map((c) => <DishCard key={c.id} card={c} />)}
    </div>
  );
}
