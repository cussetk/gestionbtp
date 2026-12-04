import { centsToInput, type Unit } from "./catalog";
import { formatQuantity } from "./documents";

/** Ligne de bon de commande telle que l'éditeur la manipule (saisies en texte). */
export type OrderLineState = {
  key: string;
  itemId: string | null;
  designation: string;
  supplierRef: string;
  qty: string;
  unit: Unit;
  cost: string;
};

let seq = 0;
export const orderLineKey = () => `o${Date.now().toString(36)}${(seq++).toString(36)}`;

export function orderLineFrom(l: { itemId: string | null; designation: string; supplierRef: string | null; quantityX1000: number; unit: string; unitCostCents: number }): OrderLineState {
  return { key: orderLineKey(), itemId: l.itemId, designation: l.designation, supplierRef: l.supplierRef ?? "", qty: formatQuantity(l.quantityX1000), unit: l.unit as Unit, cost: centsToInput(l.unitCostCents) };
}
