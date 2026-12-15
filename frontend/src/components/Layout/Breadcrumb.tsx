import React from 'react';
import { Link } from 'react-router-dom';
import { ChevronRight } from 'lucide-react';
import { C } from '../Common';

export interface Crumb {
  label: string;
  to?: string;
}

/** "Projects › ABC-01 › Plan › Tasks" — every crumb except the last is a link. */
export default function Breadcrumb({ items }: { items: Crumb[] }) {
  return (
    <nav aria-label="Breadcrumb" className="font-sans text-[13px] min-w-0">
      <ol className="flex items-center gap-1 m-0 p-0 flex-wrap" style={{ listStyle: 'none' }}>
        {items.map((item, index) => {
          const last = index === items.length - 1;
          return (
            <li key={`${item.label}-${index}`} className="inline-flex items-center gap-1 min-w-0">
              {item.to && !last ? (
                <Link to={item.to} style={{ color: C.text2, textDecoration: 'none', whiteSpace: 'nowrap' }}>{item.label}</Link>
              ) : (
                <span aria-current={last ? 'page' : undefined} className="whitespace-nowrap overflow-hidden text-ellipsis" style={{ color: last ? C.text : C.text2, fontWeight: last ? 600 : 400 }}>
                  {item.label}
                </span>
              )}
              {!last && <ChevronRight size={12} color={C.text3} aria-hidden="true" />}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
