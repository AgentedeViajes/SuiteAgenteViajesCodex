export type DestinationType = 'ciudad' | 'localidad' | 'isla' | 'región' | 'otro';

export type DestinationAliases = {
  es: string[];
  en: string[];
  local: string[];
};

export type Destination = {
  id: string;
  name: string;
  country: string;
  countryCode: string;
  type: DestinationType;
  aliases: DestinationAliases;
  introduction: string;
  keywords: string[];
};

export type CountryDestinationGroup = {
  country: string;
  countryCode: string;
  destinations: Destination[];
};

export type DestinationLibraryData = { countries: CountryDestinationGroup[] };
