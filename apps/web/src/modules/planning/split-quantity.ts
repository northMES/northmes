// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic

// Keep all six stock decimal places until the run duration rounds up to whole cycles.
function millionths(value: string) {
  const [whole, fraction = ''] = value.split('.');
  return BigInt(`${whole}${fraction.padEnd(6, '0')}`);
}

export function remainingQuantity(quantity: string, split: string) {
  const amount = millionths(quantity) - millionths(split);
  if (amount <= 0n) return undefined;
  const digits = amount.toString().padStart(7, '0');
  return `${digits.slice(0, -6)}.${digits.slice(-6)}`.replace(/\.?0+$/, '');
}
