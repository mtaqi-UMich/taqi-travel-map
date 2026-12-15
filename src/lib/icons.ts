import {
  Anchor, BedDouble, Binoculars, Building, Castle, Droplets, FerrisWheel, Flag, GraduationCap, House,
  Landmark, Map as MapIcon, MapPin, Mountain, School, ShoppingBag, Sparkles, Store, Ticket, TreePine,
  Trophy, Utensils, WavesHorizontal, type LucideIcon,
} from 'lucide-react'

/** Which icon each place "type" gets. Add your own types here (matched case-insensitively). */
const TYPE_ICONS: Record<string, LucideIcon> = {
  hike: Mountain,
  viewpoint: Binoculars,
  mountain: Mountain,
  lake: WavesHorizontal,
  beach: WavesHorizontal,
  water: WavesHorizontal,
  waterfall: Droplets,
  spring: Droplets,
  marina: Anchor,
  landmark: Landmark,
  museum: Landmark,
  university: GraduationCap,
  school: School,
  mosque: Landmark,
  castle: Castle,
  food: Utensils,
  restaurant: Utensils,
  cafe: Utensils,
  shop: ShoppingBag,
  market: Store,
  square: Building,
  city: Building,
  village: House,
  home: House,
  hotel: BedDouble,
  park: TreePine,
  stadium: Trophy,
  venue: Ticket,
  event: Ticket,
  activity: Sparkles,
  'theme park': FerrisWheel,
  state: MapIcon,
  country: Flag,
}

export function iconForType(type: string): LucideIcon {
  return TYPE_ICONS[type.trim().toLowerCase()] ?? MapPin
}
