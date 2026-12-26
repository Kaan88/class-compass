/**
 * A link to a place on the student page (S14d, D-151; S47): a real `<a href>` with the place in the
 * query string, so reload, long-press and "open in new tab" work, while a plain tap stays in the page.
 */
import type { MouseEvent, ReactNode } from 'react';
import { navHref, type NavApi, type StudentNav } from './nav.ts';

export function NavLink({ to, go, className, children, testId, ...rest }: { to: Partial<StudentNav> & { screen: StudentNav['screen'] }; go: NavApi['go']; className?: string; children: ReactNode; testId?: string; 'aria-label'?: string; 'data-tour'?: string | undefined }) {
  const target: StudentNav = { subject: null, goal: null, step: 1, ...to };
  const onClick = (e: MouseEvent<HTMLAnchorElement>) => {
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    go(target);
  };
  return (
    // S56a (D-320): a link is a control: solid, nothing decorative under it (goal cards, tiles, "all goals").
    <a className={className} href={navHref(target)} onClick={onClick} data-testid={testId} data-cc-solid="" {...rest}>
      {children}
    </a>
  );
}
