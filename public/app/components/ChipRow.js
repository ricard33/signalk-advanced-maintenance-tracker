/**
 * A labelled row of filter chips (§7.4) that is folded to a single line by
 * default. When the chips need more than one line, a toggle at the end of the
 * row shows how many are hidden ("+12") and unfolds the row; it folds it back
 * when open. Folded, the selected chips are moved to the front so an active
 * filter is never hidden.
 *
 * Whether the row overflows is measured after each render (and on window
 * resize) from the chips' offsetTop: everything below the first chip's line
 * is hidden. Without layout (jsdom) nothing overflows and no toggle shows.
 */
import { html } from '../lib/html.js';
import { tr } from '../lib/i18n.js';
import {
  useState,
  useRef,
  useLayoutEffect,
  useEffect,
} from '../../vendor/preact-hooks.js';

/**
 * @typedef {Object} ChipItem
 * @property {string} key
 * @property {string} label
 * @property {boolean} selected
 * @property {() => void} onClick
 */

/**
 * @param {{ id: string, label: string, items: ChipItem[] }} props
 */
export function ChipRow(props) {
  const [open, setOpen] = useState(false);
  const [hidden, setHidden] = useState(0);
  const [, setWidth] = useState(0);
  const listRef = useRef(/** @type {HTMLDivElement|null} */ (null));

  // Re-measure when the window is resized (the line holds more or fewer chips).
  useEffect(() => {
    const onResize = () => setWidth(window.innerWidth);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  useLayoutEffect(() => {
    const list = listRef.current;
    if (!list) return;
    const chips = /** @type {HTMLElement[]} */ (
      Array.prototype.slice.call(list.children)
    );
    if (!chips.length) {
      if (hidden) setHidden(0);
      return;
    }
    const firstTop = chips[0].offsetTop;
    let below = 0;
    for (const chip of chips) if (chip.offsetTop > firstTop + 2) below++;
    if (below !== hidden) setHidden(below);
    // Folded: clip to the first line, whatever the chip height is.
    list.style.maxHeight = open ? '' : chips[0].offsetHeight + 'px';
  });

  const items = open
    ? props.items
    : props.items
        .filter((i) => i.selected)
        .concat(props.items.filter((i) => !i.selected));
  const labelId = props.id + '-label';

  return html`
    <div class="chip-row" role="group" aria-labelledby=${labelId}>
      <span class="chips-label" id=${labelId}>${props.label}</span>
      <div
        ref=${listRef}
        id=${props.id}
        class=${'chip-row-list' + (open ? '' : ' folded')}
      >
        ${items.map(
          (item) => html`
            <button
              type="button"
              key=${item.key}
              class=${'chip' + (item.selected ? ' selected' : '')}
              aria-pressed=${item.selected}
              onClick=${item.onClick}
            >
              ${item.label}
            </button>
          `,
        )}
      </div>
      ${
        hidden || open
          ? html`<button
              type="button"
              class="chip chip-row-toggle"
              aria-expanded=${open}
              aria-controls=${props.id}
              title=${open ? tr('Show less') : tr('Show all')}
              onClick=${() => setOpen(!open)}
            >
              ${open ? null : '+' + hidden}<i
                class=${'bi ' + (open ? 'bi-chevron-up' : 'bi-chevron-down')}
              />
            </button>`
          : null
      }
    </div>
  `;
}
