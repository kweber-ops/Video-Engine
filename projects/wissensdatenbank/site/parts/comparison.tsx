// Comparison Section by Mohammad Shehadeh, https://21st.dev/@mohammadshehadeh/components/comparison-03
// Licence: MIT, see THIRD_PARTY.md.
interface Side { label: string; items: string[] }
interface Props { id: string; title: string; before: Side; after: Side }

/** Pairs: what it is like today, muted, and what it is like afterwards, on a card. On a phone the two of a pair stand one below the other. In a wide window all the cards become one, and every pair reads across. */
export default function Comparison({ id, title, before, after }: Props) {
  const last = before.items.length - 1;
  return (
    <section id={id} className="section">
      <h2>{title}</h2>
      <ul className="mt-10 grid gap-9 lg:mt-14 lg:gap-0">
        {before.items.map((now, i) => (
          <li key={now} className="lg:grid lg:grid-cols-[5fr_6fr]">
            <div className={`text-muted-foreground lg:pr-12 ${i ? '' : 'lg:pt-8'}`}>
              <p className={i ? 'sr-only' : 'pb-2 text-base font-medium lg:pb-5'}>{before.label}</p>
              <p className="text-(length:--size-lead) leading-snug lg:border-t lg:border-border lg:py-7">{now}</p>
            </div>
            <div className={`mt-4 rounded-xl bg-card px-6 py-5 text-card-foreground lg:mt-0 lg:px-12 ${i ? 'lg:rounded-t-none lg:pt-0' : 'lg:pt-8'} ${i < last ? 'lg:rounded-b-none lg:pb-0' : 'lg:pb-2'}`}>
              <p className={i ? 'sr-only' : 'pb-2 text-base font-medium text-primary lg:pb-5'}>{after.label}</p>
              <p className="font-heading text-[1.375rem] font-semibold leading-snug tracking-tight text-balance lg:border-t lg:border-border lg:py-7 lg:text-[1.625rem]">{after.items[i]}</p>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
