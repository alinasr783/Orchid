import {
  Beaker, TestTube, TestTubes, BarChart3, Microscope, Dna, Building2, Wrench, FlaskConical, FlaskRound,
  Atom, Truck, ShieldCheck, Package, Settings, Leaf, Pill, Syringe, Thermometer, Factory, GraduationCap,
  Headphones, ClipboardCheck, Globe, Award, Zap, Droplet, Scale,
} from 'lucide-react'

export const SERVICE_ICONS = {
  Beaker, TestTube, TestTubes, BarChart3, Microscope, Dna, Building2, Wrench, FlaskConical, FlaskRound,
  Atom, Truck, ShieldCheck, Package, Settings, Leaf, Pill, Syringe, Thermometer, Factory, GraduationCap,
  Headphones, ClipboardCheck, Globe, Award, Zap, Droplet, Scale,
}

export function serviceIcon(name) {
  return SERVICE_ICONS[name] || Wrench
}
