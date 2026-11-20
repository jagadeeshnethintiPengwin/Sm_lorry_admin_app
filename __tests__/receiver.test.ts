import {
  NO_RECEIVER,
  customerAsReceiver,
  formatReceiverPhone,
  hasReceiverProblems,
  receiverBody,
  receiverPhoneInput,
  receiverProblems,
} from '../src/utils/receiver';

describe('receiverPhoneInput', () => {
  it('keeps the ten digits of a pasted +91 number', () => {
    expect(receiverPhoneInput('+91 98765 43210')).toBe('9876543210');
    expect(receiverPhoneInput('+91-98765-43210')).toBe('9876543210');
    expect(receiverPhoneInput('919876543210')).toBe('9876543210');
  });

  it('drops a trunk zero', () => {
    expect(receiverPhoneInput('09876543210')).toBe('9876543210');
  });

  it('refuses an eleventh digit instead of shifting the number', () => {
    expect(receiverPhoneInput('98765432101')).toBe('9876543210');
  });

  it('keeps a number that happens to start with 91 while it is typed', () => {
    expect(receiverPhoneInput('919')).toBe('919');
    expect(receiverPhoneInput('9198765432')).toBe('9198765432');
  });
});

describe('receiverProblems', () => {
  it('asks for both when empty', () => {
    expect(receiverProblems(NO_RECEIVER)).toEqual({
      name: "Enter the receiver's name",
      phone: "Enter the receiver's mobile number",
    });
  });

  it('accepts a real name and mobile', () => {
    const problems = receiverProblems({ name: "Anita D'Souza", phone: '9876543210' });
    expect(hasReceiverProblems(problems)).toBe(false);
  });

  it('refuses digits in a name, a short number and a landline-shaped one', () => {
    expect(receiverProblems({ name: 'Ravi 2', phone: '98765' })).toEqual({
      name: 'Use letters only — no digits or symbols',
      phone: 'A mobile number is 10 digits',
    });
    expect(receiverProblems({ name: 'Ravi', phone: '4012345678' }).phone).toBe(
      'Indian mobile numbers start with 6, 7, 8 or 9',
    );
  });
});

describe('receiverBody', () => {
  it('sends a tidied name and the ten digits', () => {
    expect(receiverBody({ name: '  Anita   Sharma ', phone: '+91 98765 43210' })).toEqual({
      receiverName: 'Anita Sharma',
      receiverPhone: '9876543210',
    });
  });
});

describe('customerAsReceiver', () => {
  it('uses the contact and mobile when both are usable', () => {
    expect(customerAsReceiver('Naresh', '+918328687513')).toEqual({
      name: 'Naresh',
      phone: '8328687513',
    });
  });

  it('is null when the contact or mobile would fail the form', () => {
    expect(customerAsReceiver('', '+918328687513')).toBeNull();
    expect(customerAsReceiver('Naresh', '')).toBeNull();
    expect(customerAsReceiver('Naresh', '12345')).toBeNull();
  });
});

describe('formatReceiverPhone', () => {
  it('spaces a ten-digit mobile and leaves anything else', () => {
    expect(formatReceiverPhone('9876543210')).toBe('+91 98765 43210');
    expect(formatReceiverPhone('98765')).toBe('98765');
  });
});
