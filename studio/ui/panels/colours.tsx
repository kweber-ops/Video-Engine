// The ten colour roles of the film. Only colours of the brand kit can be chosen, there is no free picker.
import { COLOR_ROLES, type ColorRole } from '../../engine/types.ts';
import { Head, Popup } from '../parts.tsx';
import { change, useStore } from '../store.ts';

const ROLE: Record<ColorRole, string> = {
  paper: 'Paper', card: 'Card', ink: 'Text', muted: 'Quiet text', accent: 'Accent', accent2: 'Second accent', onAccent: 'Text on accent', night: 'Night', nightCard: 'Card at night', onNight: 'Text at night',
};
/** 'dark.surfaceMuted' is "dark surface muted". */
const spoken = (name: string): string => name.replace('.', ' ').replace(/[A-Z0-9]/g, c => ` ${c.toLowerCase()}`);

export function Colours() {
  const colors = useStore(s => s.edit.colors), kit = useStore(s => s.state!.brand);
  return (
    <section className="panel colours" aria-label="Colours">
      <Head title="Colours" fact={`from the kit of ${kit.name}`} />
      <div className="swatches">
        {COLOR_ROLES.map(role => (
          <Popup key={role} label={`${ROLE[role]}: ${spoken(colors[role])}`} button={<><i style={{ background: kit.colors[colors[role]] }} /><span>{ROLE[role]}</span><small>{spoken(colors[role])}</small></>}>
            {close => (
              <>
                <h3>{ROLE[role]}</h3>
                <div className="kit" role="radiogroup" aria-label={ROLE[role]}>
                  {Object.entries(kit.colors).map(([name, hex]) => <button key={name} type="button" role="radio" aria-checked={name === colors[role]} autoFocus={name === colors[role]} onClick={() => { close(); change([{ do: 'set', at: `colors/${role}`, to: name }]); }}><i style={{ background: hex }} />{spoken(name)}<small>{hex}</small></button>)}
                </div>
              </>
            )}
          </Popup>
        ))}
      </div>
    </section>
  );
}
