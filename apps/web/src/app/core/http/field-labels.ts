/**
 * What the user calls a request field, for "Check these fields: …". Keyed by the last part of
 * the path the API sends (`amount.currency` -> `currency`). A field missing here is left out of
 * the list: it is not one a form shows.
 */
export function fieldLabel(path: string): string | null {
  const name = path.slice(path.lastIndexOf('.') + 1);
  switch (name) {
    case 'email':
      return $localize`:Request field name:email`;
    case 'password':
      return $localize`:Request field name:password`;
    case 'token':
      return $localize`:Request field name:link`;
    case 'captchaToken':
      return $localize`:Request field name:robot check`;
    case 'locale':
      return $localize`:Request field name:language`;
    case 'timeZone':
    case 'tz':
      return $localize`:Request field name:time zone`;
    case 'source':
      return $localize`:Request field name:file format`;
    case 'utcOffsetMinutes':
      return $localize`:Request field name:time zone of the file`;
    case 'bookedAt':
      return $localize`:Request field name:date`;
    case 'description':
      return $localize`:Request field name:description`;
    case 'amount':
    case 'amountMinor':
      return $localize`:Request field name:amount`;
    case 'currency':
      return $localize`:Request field name:currency`;
    case 'displayCurrency':
      return $localize`:Request field name:display currency`;
    case 'category':
      return $localize`:Request field name:category`;
    case 'isTransfer':
      return $localize`:Request field name:own transfer`;
    case 'month':
    case 'from':
    case 'to':
      return $localize`:Request field name:month`;
    case 'query':
      return $localize`:Request field name:search`;
    case 'sources':
      return $localize`:Request field name:sources`;
    default:
      return null;
  }
}
