import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/preact';
import { html } from '../../public/app/lib/html.js';
import { ChipRow } from '../../public/app/components/ChipRow.js';

function items(names, selected, onClick) {
  return names.map((name) => ({
    key: name,
    label: name,
    selected: name === selected,
    onClick: () => onClick(name),
  }));
}

/** Fake a layout where the chips wrap `perLine` to a line (jsdom has none). */
function fakeLayout(perLine) {
  const top = vi
    .spyOn(HTMLElement.prototype, 'offsetTop', 'get')
    .mockImplementation(function () {
      const list = this.parentElement;
      if (!list || !list.classList.contains('chip-row-list')) return 0;
      const index = Array.prototype.indexOf.call(list.children, this);
      return Math.floor(index / perLine) * 30;
    });
  const height = vi
    .spyOn(HTMLElement.prototype, 'offsetHeight', 'get')
    .mockReturnValue(26);
  return () => {
    top.mockRestore();
    height.mockRestore();
  };
}

let restore = () => {};
afterEach(() => restore());

const NAMES = ['Anchor', 'Bilge', 'Engine', 'Galley', 'Rigging', 'Sails'];

describe('ChipRow (§7.4)', () => {
  it('shows no toggle when the chips fit on one line', () => {
    render(
      html`<${ChipRow} id="f" label="TAGS:" items=${items(NAMES, null, vi.fn())} />`,
    );
    expect(screen.getByText('TAGS:')).toBeTruthy();
    expect(screen.getAllByRole('button')).toHaveLength(NAMES.length);
    expect(document.querySelector('.chip-row-toggle')).toBeNull();
  });

  it('folds to one line by default, with a "+N" toggle that unfolds it', async () => {
    restore = fakeLayout(4);
    const onClick = vi.fn();
    render(
      html`<${ChipRow} id="f" label="TAGS:" items=${items(NAMES, null, onClick)} />`,
    );
    const toggle = await waitFor(() => {
      const el = document.querySelector('.chip-row-toggle');
      expect(el).toBeTruthy();
      return el;
    });
    expect(toggle.textContent.trim()).toBe('+2');
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    const list = document.getElementById('f');
    expect(list.classList.contains('folded')).toBe(true);
    expect(list.style.maxHeight).toBe('26px');

    fireEvent.click(toggle);
    await waitFor(() =>
      expect(toggle.getAttribute('aria-expanded')).toBe('true'),
    );
    expect(list.classList.contains('folded')).toBe(false);
    expect(list.style.maxHeight).toBe('');
    expect(toggle.title).toBe('Show less');

    fireEvent.click(screen.getByText('Sails'));
    expect(onClick).toHaveBeenCalledWith('Sails');
  });

  it('folded, puts the selected chip first so it stays visible', async () => {
    restore = fakeLayout(4);
    render(
      html`<${ChipRow} id="f" label="TAGS:" items=${items(NAMES, 'Sails', vi.fn())} />`,
    );
    const chips = () =>
      Array.from(document.querySelectorAll('#f .chip')).map((el) =>
        el.textContent.trim(),
      );
    expect(chips()[0]).toBe('Sails');
    expect(
      document.querySelector('#f .chip.selected').getAttribute('aria-pressed'),
    ).toBe('true');

    fireEvent.click(
      await waitFor(() => document.querySelector('.chip-row-toggle')),
    );
    // unfolded: back in their usual order
    await waitFor(() => expect(chips()).toEqual(NAMES));
  });
});
