'use client';

import { useState } from 'react';
import { money } from '@/lib/format';

// Producto del pedido cargado a mano, con sus opciones (tamaño, relleno…): así el precio,
// los insumos y la lista de compras salen igual que en un pedido del link.
export default function ManualProduct({ products }) {
  const [id, setId] = useState(products[0]?.id || '');
  const p = products.find((x) => x.id === id);
  return (
    <>
      <div className="field">
        <label>Producto</label>
        <select name="product_id" required value={id} onChange={(e) => setId(e.target.value)}>
          {products.map((x) => <option key={x.id} value={x.id}>{x.name} ({money(x.price)})</option>)}
        </select>
      </div>
      {(p?.options || []).map((g, gi) => (
        <div className="field" key={`${id}-${gi}`}>
          <label>{g.name}{g.required ? '' : ' (opcional)'}</label>
          <select name={`opt_${gi}`} defaultValue={g.required ? '0' : ''}>
            {!g.required && <option value="">Sin elegir</option>}
            {(g.choices || []).map((c, ci) => <option key={ci} value={ci}>{c.label}{Number(c.delta) ? ` (+${money(c.delta)})` : ''}</option>)}
          </select>
        </div>
      ))}
    </>
  );
}
