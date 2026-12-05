"use client";

import { FLOORS, floorOption } from "@ration/api";
import { useId } from "react";

import { Chip } from "@/components/ui";
import { word } from "@ration/shared/src/words";

/**
 * Heavy items to the door (heavy build, mockup Address-Web): the floor (a list: Ground, 1st ...
 * 30th) and, above the ground floor, "Lift in the building?" Yes / No. The delivery partner sees
 * them before setting out. The forms check them on Save (floorFormError).
 */
export function FloorLift({ floor, lift, onFloor, onLift }: {
  floor: number | null;
  lift: boolean | null;
  onFloor: (floor: number) => void;
  onLift: (lift: boolean) => void;
}) {
  const id = useId();
  return (
    <div className="space-y-3">
      <label htmlFor={`${id}-floor`} className="block space-y-1">
        <span className="text-label font-semibold text-ink">{word("location.floor")}</span>
        <select
          id={`${id}-floor`}
          name="floor"
          value={floor == null ? "" : String(floor)}
          onChange={(e) => e.target.value !== "" && onFloor(Number(e.target.value))}
          className="h-12 w-full cursor-pointer rounded-xl border border-line bg-card px-3 text-title text-ink outline-none focus:border-primary-ink focus:ring-1 focus:ring-primary-ink"
        >
          <option value="" disabled>{word("location.chooseTheFloor")}</option>
          {FLOORS.map((n) => <option key={n} value={n}>{n === 0 ? word("location.ground") : word("location.floor2", { n: floorOption(n) })}</option>)}
        </select>
      </label>
      {floor != null && floor > 0 ? (
        <div className="space-y-1">
          <p id={`${id}-lift`} className="text-label font-semibold text-ink">{word("location.liftInTheBuilding2")}</p>
          <div className="flex gap-2" role="group" aria-labelledby={`${id}-lift`}>
            <Chip selected={lift === true} onClick={() => onLift(true)}>{word("location.yes")}</Chip>
            <Chip selected={lift === false} onClick={() => onLift(false)}>{word("common.no")}</Chip>
          </div>
        </div>
      ) : null}
      <p className="text-caption text-muted">{word("location.theDeliveryPartnerSees")}</p>
    </div>
  );
}
