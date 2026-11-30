import {
  normalisePhone,
  PHONE_COUNTRY_CODE,
  PHONE_NATIONAL_LENGTH,
  toNationalPhoneDigits,
  validatePhone,
} from '@/utils/validation';

describe('toNationalPhoneDigits', () => {
  it('keeps a plain ten-digit number unchanged', () => {
    expect(toNationalPhoneDigits('9876543210')).toBe('9876543210');
  });

  it('drops the separators people type', () => {
    expect(toNationalPhoneDigits('98765 43210')).toBe('9876543210');
    expect(toNationalPhoneDigits('98765-43210')).toBe('9876543210');
    expect(toNationalPhoneDigits('(98765) 43210')).toBe('9876543210');
  });

  // Pasting a number with a country code, and reopening a contact saved in the
  // stored +91 form, both have to land on the same ten digits.
  it('strips a country code rather than truncating the wrong end', () => {
    expect(toNationalPhoneDigits('+919876543210')).toBe('9876543210');
    expect(toNationalPhoneDigits('+91 98765 43210')).toBe('9876543210');
    expect(toNationalPhoneDigits('919876543210')).toBe('9876543210');
  });

  it('strips a national trunk prefix', () => {
    expect(toNationalPhoneDigits('09876543210')).toBe('9876543210');
  });

  // Typing is never fought: the leading digits stay put and only the overflow
  // is discarded, so holding a key cannot silently rewrite the number.
  it('caps at ten digits by dropping trailing input', () => {
    expect(toNationalPhoneDigits('98765432109999')).toHaveLength(PHONE_NATIONAL_LENGTH);
    expect(toNationalPhoneDigits('7000000000123')).toBe('7000000000');
  });

  // "91" is also the start of a real mobile number. Stripping it mid-typing
  // would delete digits the user had just entered.
  it('leaves a half-typed number that merely begins with 91 alone', () => {
    expect(toNationalPhoneDigits('91')).toBe('91');
    expect(toNationalPhoneDigits('9198765')).toBe('9198765');
  });

  it('returns nothing for input with no digits', () => {
    expect(toNationalPhoneDigits('')).toBe('');
    expect(toNationalPhoneDigits('not a number')).toBe('');
  });
});

describe('validatePhone', () => {
  it('accepts every valid Indian mobile prefix', () => {
    ['6000000000', '7012345678', '8876543210', '9876543210'].forEach((number) =>
      expect(validatePhone(number)).toBeNull()
    );
  });

  it('rejects a number that is short of ten digits', () => {
    expect(validatePhone('98765')).toMatch(/10 digits/);
  });

  it('rejects a number that cannot be an Indian mobile', () => {
    expect(validatePhone('1234567890')).toMatch(/6, 7, 8 or 9/);
    expect(validatePhone('5876543210')).toMatch(/6, 7, 8 or 9/);
  });

  it('asks for a number when the field is empty', () => {
    expect(validatePhone('')).toMatch(/Enter a mobile number/);
  });

  it('accepts a pasted number that already carries the country code', () => {
    expect(validatePhone('+91 98765 43210')).toBeNull();
  });
});

describe('normalisePhone', () => {
  // Storage is always E.164: SmsManager cannot reliably dial a bare national
  // number, and mixing forms in one contact list guarantees some of them fail.
  it('prefixes the country code exactly once, whatever was typed', () => {
    ['9876543210', '98765 43210', '+919876543210', '09876543210'].forEach((input) =>
      expect(normalisePhone(input)).toBe('+919876543210')
    );
  });

  it('produces a value the country-code constant agrees with', () => {
    expect(normalisePhone('9876543210').startsWith(PHONE_COUNTRY_CODE)).toBe(true);
  });
});
