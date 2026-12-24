import type { ValidationError } from '@nestjs/common';
import { validationError } from './configure-app';

describe('validationError', () => {
  it('gives nested fields as paths, each once', () => {
    const errors: ValidationError[] = [
      {
        property: 'amount',
        children: [
          {
            property: 'currency',
            constraints: { isIn: 'currency must be one of: UAH, USD' },
            children: [],
          },
        ],
      },
      {
        property: 'description',
        constraints: {
          isString: 'description must be a string',
          maxLength: 'description must be shorter than 200 characters',
        },
        children: [],
      },
    ];
    expect(validationError(errors).getResponse()).toEqual({
      statusCode: 400,
      code: 'invalid-request',
      message:
        'currency must be one of: UAH, USD. description must be a string. description must be shorter than 200 characters',
      params: { fields: ['amount.currency', 'description'] },
    });
  });
});
