import PlacementDrive from "../modules/placementDrive/placementDrive.model.js";

export const id = "015_placement_drive_indexes";
export const description = "Create PlacementDrive query and unique drive_code indexes";

export async function up() {
  await PlacementDrive.syncIndexes();
}
