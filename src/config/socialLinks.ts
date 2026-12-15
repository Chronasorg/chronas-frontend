/**
 * The social channels of Chronas, in one place for the Info dialog and the
 * navigation rail, so a changed address is changed everywhere.
 *
 * The Facebook page is new and has no username yet; once `chronas.map` can be
 * claimed there, the address can become https://www.facebook.com/chronas.map.
 */

export type SocialNetwork = 'instagram' | 'facebook' | 'reddit' | 'twitter';

export interface SocialLink {
  network: SocialNetwork;
  href: string;
  /** Key of the link text ("Follow us on …") in the language files */
  labelKey: string;
  /** Shown in the navigation rail too (the channels Chronas posts on) */
  inRail: boolean;
}

export const SOCIAL_LINKS: readonly SocialLink[] = [
  {
    network: 'instagram',
    href: 'https://www.instagram.com/chronas.map/',
    labelKey: 'info.followInstagram',
    inRail: true,
  },
  {
    network: 'facebook',
    href: 'https://www.facebook.com/profile.php?id=61597263405869',
    labelKey: 'info.followFacebook',
    inRail: true,
  },
  {
    network: 'reddit',
    href: 'https://www.reddit.com/user/chronas_map/',
    labelKey: 'info.followReddit',
    inRail: true,
  },
  {
    network: 'twitter',
    href: 'https://twitter.com/Chronasorg',
    labelKey: 'info.followTwitter',
    inRail: true,
  },
];
