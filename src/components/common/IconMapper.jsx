import React from 'react';
import { Image, Dumbbell, Briefcase, LayoutGrid, Home, Terminal } from 'lucide-react';

const iconMap = {
  Image,
  Dumbbell,
  Briefcase,
  LayoutGrid,
  Home,
  Terminal
};

export default function IconMapper({ name, className = '', size = 20 }) {
  const IconComponent = iconMap[name] || LayoutGrid;
  return <IconComponent className={className} size={size} />;
}