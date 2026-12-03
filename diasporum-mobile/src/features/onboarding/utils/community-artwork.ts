/**
 * Onboarding artwork for a community. The London-skyline community scene is
 * only used when the community is actually in the United Kingdom; every
 * other destination gets the neutral global-connection artwork.
 */

const UK_COMMUNITY: number = require('../../../../assets/images/backgrounds/05_community_belonging.png');
const GLOBAL: number = require('../../../../assets/images/backgrounds/02_global_connection.png');

export function communityArtwork(destinationIso2: string | null | undefined): number {
  return destinationIso2?.toUpperCase() === 'GB' ? UK_COMMUNITY : GLOBAL;
}
