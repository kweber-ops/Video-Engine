// Feature Overview Bento by Mohammad Shehadeh, https://21st.dev/@mohammadshehadeh/components/feature-10
// Licence: MIT, see THIRD_PARTY.md.
interface Tile { question: string; answer: string; source: string; wide?: boolean }
interface Props { id: string; title: string; place: string; tiles: Tile[]; note: string }

/** Questions with their answers on one lattice of hairlines, in cells of different width. As in the film: the question small and grey, the answer large, and below it the place where it is written.
 *  The lines are the ground of the grid, so every row has to be full. */
export default function QuestionGrid({ id, title, place, tiles, note }: Props) {
  if (tiles.reduce((n, t) => n + (t.wide ? 7 : 5), 0) % 12) throw new Error('every row of the grid needs one wide and one normal tile');
  return (
    <section id={id} className="section">
      <h2>{title}</h2>
      <div className="mt-10 grid gap-px overflow-hidden rounded-xl border border-border bg-border lg:mt-14 lg:grid-cols-12">
        {tiles.map(t => (
          <div key={t.question} className={`flex flex-col bg-card p-6 text-card-foreground sm:p-8 lg:min-h-64 lg:p-10 ${t.wide ? 'lg:col-span-7' : 'lg:col-span-5'}`}>
            <h3 className="font-sans text-lg leading-snug font-medium tracking-normal text-muted-foreground lg:text-xl">{t.question}</h3>
            <p className="font-heading mt-3 text-[1.625rem] leading-tight font-semibold tracking-tight text-balance lg:mt-4 lg:text-[2rem]">{t.answer}</p>
            <p className="mt-auto pt-6 text-base leading-normal text-muted-foreground"><span className="block font-medium text-primary">{place}</span>{t.source}</p>
          </div>
        ))}
      </div>
      <p className="note mt-5">{note}</p>
    </section>
  );
}
