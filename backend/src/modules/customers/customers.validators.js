const { z } = require('zod');
const { nameField, optionalEmailField, contactTextField } = require('../../core/validation/fields');

const customerCreateSchema = z.object({
  name: nameField,
  idNumber: contactTextField,
  phone: contactTextField,
  email: optionalEmailField,
});

// Fecha de pago del fiado: día (AAAA-MM-DD) o null para quitarla.
const paymentDueDateField = z
  .union([z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Fecha inválida'), z.null()])
  .transform((value) => (value ? new Date(`${value}T00:00:00.000Z`) : null))
  .refine((value) => value === null || !Number.isNaN(value.getTime()), 'Fecha inválida');

const customerUpdateSchema = customerCreateSchema.partial().extend({ paymentDueDate: paymentDueDateField.optional() });

const paymentSchema = z.object({
  amount: z.number().positive().max(1e9).transform((value) => Math.round(value * 100) / 100),
  method: z.enum(['CASH', 'CARD', 'TRANSFER', 'OTHER']).default('CASH'),
  notes: z.string().trim().max(300).optional(),
});

module.exports = { customerCreateSchema, customerUpdateSchema, paymentSchema };
