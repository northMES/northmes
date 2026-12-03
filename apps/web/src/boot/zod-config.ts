// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { z } from 'zod';

// Zod 4 probes for eval with new Function("") the first time an object schema parses. The web's
// script-src has no 'unsafe-eval', so the probe is refused and the browser reports a CSP violation
// on every page load. Jitless parsing skips the probe; main.tsx imports this module first.
z.config({ jitless: true });
