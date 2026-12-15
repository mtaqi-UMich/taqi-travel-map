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

/** Soft gradient used as the "photo" on a pin when a place has no photos yet. */
export function tileGradient(type: string): string {
  const t = type.trim().toLowerCase()
  const g = (a: string, b: string) => `linear-gradient(145deg, ${a} 0%, ${b} 100%)`
  if (['hike', 'viewpoint', 'mountain', 'park'].includes(t)) return g('#6aa5ff', '#2b4fa8')
  if (['lake', 'beach', 'water', 'waterfall', 'spring', 'marina'].includes(t)) return g('#3fd6c6', '#0b6b84')
  if (['landmark', 'museum', 'mosque', 'castle', 'square'].includes(t)) return g('#ffbf5e', '#c0661a')
  if (['food', 'restaurant', 'cafe', 'shop', 'market'].includes(t)) return g('#ff8db1', '#b8326a')
  if (['university', 'school'].includes(t)) return g('#b9a2ff', '#5b3fc4')
  if (['stadium', 'venue', 'event', 'activity', 'theme park'].includes(t)) return g('#ff9a7a', '#c2413a')
  if (['city', 'state', 'country', 'village', 'home', 'hotel'].includes(t)) return g('#9fb3cc', '#3b4c66')
  return g('#64d99b', '#1d7a55')
}
