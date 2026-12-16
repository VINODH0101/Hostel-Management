"use client";

import * as React from "react";
import { ArrowRightLeft, BedDouble, Plus, Search } from "lucide-react";
import { BedStatusBadge } from "@/components/status-badge";
import {
  ActionFeedback,
  type FeedbackState,
} from "@/components/ui/action-feedback";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PageHeader } from "@/components/ui/page-header";
import {
  PaginationControls,
  usePagination,
} from "@/components/ui/pagination-controls";
import { Select } from "@/components/ui/select";
import { CardGridSkeleton } from "@/components/ui/skeleton";
import { useToast } from "@/components/ui/toast";
import { formatApiErrorMessage, readJsonSafe, toErrorMessage } from "@/lib/http";
import { formatINR, rupeesToPaise } from "@/lib/money";

type RoomData = {
  occupancy: {
    physicalCapacity: number;
    sellableCapacity: number;
    vacantCount: number;
    reservedCount: number;
    occupiedCount: number;
    cleaningCount: number;
    maintenanceCount: number;
  };
  rooms: Array<{ id: string; roomNumber: string; isAccessible: boolean }>;
  beds: Array<{
    id: string;
    roomId: string;
    bedCode: string;
    status: string;
    monthlyRentPaise: number;
    depositPaise: number;
    notes: string | null;
  }>;
  buildings: Array<{ id: string; name: string }>;
  floors: Array<{ id: string; label: string }>;
  activeStays: Array<{
    stayId: string;
    bedId: string;
    residentId: string;
    residentName: string;
    monthlyRentPaise: number;
  }>;
  activeHolds: Array<{
    holdId: string;
    bedId: string;
    residentId: string;
    residentName: string;
    expiresAt: string;
  }>;
};

export default function RoomsAndBedsPage() {
  const { toast } = useToast();
  const [properties, setProperties] = React.useState<
    Array<{ id: string; name: string; code: string }>
  >([]);
  const [propertyId, setPropertyId] = React.useState("");
  const [data, setData] = React.useState<RoomData | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [residentsList, setResidentsList] = React.useState<
    Array<{ id: string; fullName: string; phone: string }>
  >([]);
  const [statusFilter, setStatusFilter] = React.useState("ALL");
  const [roomSearch, setRoomSearch] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);
  const [boardFeedback, setBoardFeedback] = React.useState<FeedbackState>(null);
  const [addRoomError, setAddRoomError] = React.useState<string | null>(null);
  const [bedActionError, setBedActionError] = React.useState<string | null>(null);
  const [submitting, setSubmitting] = React.useState(false);
  const [busyBedId, setBusyBedId] = React.useState<string | null>(null);

  const [showAddRoom, setShowAddRoom] = React.useState(false);
  const [roomForm, setRoomForm] = React.useState({
    roomNumber: "",
    roomTypeName: "Twin Sharing",
    capacity: 2,
    monthlyRentRupees: "9000",
    depositRupees: "10000",
  });

  const [selectedBed, setSelectedBed] = React.useState<RoomData["beds"][number] | null>(
    null
  );
  const [actionType, setActionType] = React.useState<
    "RESERVE" | "CHECKIN" | "TRANSFER" | null
  >(null);
  const [selectedResidentId, setSelectedResidentId] = React.useState("");
  const [transferTargetBedId, setTransferTargetBedId] = React.useState("");
  const [transferReason, setTransferReason] = React.useState("");

  const loadRooms = React.useCallback(async (pid: string) => {
    if (!pid) return;
    try {
      const [roomRes, resRes] = await Promise.all([
        fetch(`/api/rooms?propertyId=${encodeURIComponent(pid)}`),
        fetch(`/api/residents?propertyId=${encodeURIComponent(pid)}&limit=100`),
      ]);
      const [roomJson, resJson] = await Promise.all([
        roomRes.ok ? readJsonSafe<RoomData>(roomRes) : null,
        resRes.ok
          ? readJsonSafe<{ residents?: typeof residentsList }>(resRes)
          : null,
      ]);
      if (roomJson) setData(roomJson);
      if (resJson) setResidentsList(resJson.residents ?? []);
    } catch (err) {
      setError(toErrorMessage(err, "Unable to load rooms"));
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res = await fetch("/api/properties");
        if (!active) return;
        const propJson = res.ok
          ? await readJsonSafe<{ properties?: typeof properties }>(res)
          : null;
        const list = propJson?.properties ?? [];
        setProperties(list);
        if (list.length > 0) {
          const firstId = list[0]!.id;
          setPropertyId(firstId);
          await loadRooms(firstId);
        } else {
          setLoading(false);
        }
      } catch {
        if (active) {
          setError("Unable to load properties right now.");
          setLoading(false);
        }
      }
    })();
    return () => {
      active = false;
    };
  }, [loadRooms]);

  async function createRoom(e: React.FormEvent) {
    e.preventDefault();
    if (!data?.buildings[0] || !data.floors[0]) return;
    setSubmitting(true);
    setAddRoomError(null);
    try {
      const res = await fetch("/api/rooms", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          propertyId,
          buildingId: data.buildings[0].id,
          floorId: data.floors[0].id,
          roomNumber: roomForm.roomNumber,
          roomTypeName: roomForm.roomTypeName,
          capacity: Number(roomForm.capacity),
          monthlyRentPaise: rupeesToPaise(roomForm.monthlyRentRupees),
          depositPaise: rupeesToPaise(roomForm.depositRupees),
        }),
      });
      const json = await readJsonSafe<{
        room?: { roomNumber: string };
        beds?: unknown[];
      }>(res);
      if (!res.ok) {
        setAddRoomError(formatApiErrorMessage(json, "Failed to create room"));
        return;
      }
      setShowAddRoom(false);
      setRoomForm({
        roomNumber: "",
        roomTypeName: "Twin Sharing",
        capacity: 2,
        monthlyRentRupees: "9000",
        depositRupees: "10000",
      });
      const msg = `Room ${json?.room?.roomNumber ?? ""} created with ${json?.beds?.length ?? 0} bed(s).`;
      setBoardFeedback({ type: "success", text: msg });
      toast({
        variant: "success",
        title: `Room ${json?.room?.roomNumber ?? ""} created`,
        description: `${json?.beds?.length ?? 0} bed(s) added and available to rent.`,
      });
      await loadRooms(propertyId);
    } catch (err) {
      setAddRoomError(toErrorMessage(err, "Invalid room inputs"));
    } finally {
      setSubmitting(false);
    }
  }

  async function toggleBedStatus(bedId: string, nextStatus: "VACANT" | "MAINTENANCE") {
    setBoardFeedback(null);
    setBusyBedId(bedId);
    try {
      const res = await fetch(`/api/beds/${bedId}/status`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          status: nextStatus,
          reason:
            nextStatus === "MAINTENANCE"
              ? "Blocked for maintenance"
              : "Now available to rent",
        }),
      });
      const json = await readJsonSafe(res);
      if (!res.ok) {
        const msg = formatApiErrorMessage(json, "Status update failed");
        setBoardFeedback({ type: "error", text: msg });
        toast({ variant: "error", title: "Status update failed", description: msg });
        return;
      }
      toast({
        variant: "info",
        title: `Bed marked ${nextStatus}`,
      });
      await loadRooms(propertyId);
    } catch (err) {
      const msg = toErrorMessage(err, "Status update failed");
      setBoardFeedback({ type: "error", text: msg });
      toast({ variant: "error", title: "Status update failed", description: msg });
    } finally {
      setBusyBedId(null);
    }
  }

  async function submitBedAction(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedBed || !actionType) return;
    setSubmitting(true);
    setBedActionError(null);
    try {
      if (actionType === "RESERVE") {
        const res = await fetch("/api/beds/reserve", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            bedId: selectedBed.id,
            residentId: selectedResidentId,
            expiresInHours: 48,
          }),
        });
        const json = await readJsonSafe(res);
        if (!res.ok) {
          setBedActionError(formatApiErrorMessage(json, "Reserve failed"));
          return;
        }
        setBoardFeedback({ type: "success", text: `Reserved bed ${selectedBed.bedCode}.` });
        toast({ variant: "success", title: `Reserved bed ${selectedBed.bedCode}` });
      } else if (actionType === "CHECKIN") {
        const hold = data?.activeHolds.find((h) => h.bedId === selectedBed.id);
        const res = await fetch("/api/stays/checkin", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            bedId: selectedBed.id,
            residentId: hold?.residentId ?? selectedResidentId,
            holdId: hold?.holdId,
            keysIssued: true,
            rulesAccepted: true,
          }),
        });
        const json = await readJsonSafe(res);
        if (!res.ok) {
          setBedActionError(formatApiErrorMessage(json, "Check-in failed"));
          return;
        }
        setBoardFeedback({ type: "success", text: `Checked in to ${selectedBed.bedCode}.` });
        toast({ variant: "success", title: `Checked in to ${selectedBed.bedCode}` });
      } else if (actionType === "TRANSFER") {
        const stay = data?.activeStays.find((s) => s.bedId === selectedBed.id);
        if (!stay) {
          setBedActionError("Active stay not found for this bed.");
          return;
        }
        const res = await fetch(`/api/stays/${stay.stayId}/transfer`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            targetBedId: transferTargetBedId,
            reason: transferReason,
          }),
        });
        const json = await readJsonSafe(res);
        if (!res.ok) {
          setBedActionError(formatApiErrorMessage(json, "Transfer failed"));
          return;
        }
        setBoardFeedback({
          type: "success",
          text: `Transfer complete from ${selectedBed.bedCode} (previous bed set to CLEANING).`,
        });
        toast({
          variant: "success",
          title: "Bed transfer complete",
          description: "Previous bed moved to CLEANING for turnover.",
        });
      }

      setActionType(null);
      setSelectedBed(null);
      await loadRooms(propertyId);
    } catch (err) {
      setBedActionError(toErrorMessage(err, "Operation failed"));
    } finally {
      setSubmitting(false);
    }
  }

  async function cancelHold(holdId: string, bedId: string) {
    setBoardFeedback(null);
    setBusyBedId(bedId);
    try {
      const res = await fetch(`/api/holds/${holdId}/cancel`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason: "Cancelled by operator" }),
      });
      const json = await readJsonSafe(res);
      if (!res.ok) {
        const msg = formatApiErrorMessage(json, "Could not cancel hold");
        setBoardFeedback({ type: "error", text: msg });
        toast({ variant: "error", title: "Could not cancel hold", description: msg });
        return;
      }
      toast({ variant: "info", title: "Reservation hold cancelled" });
      await loadRooms(propertyId);
    } catch (err) {
      const msg = toErrorMessage(err, "Could not cancel hold");
      setBoardFeedback({ type: "error", text: msg });
      toast({ variant: "error", title: "Could not cancel hold", description: msg });
    } finally {
      setBusyBedId(null);
    }
  }

  const stayByBed = new Map(data?.activeStays.map((s) => [s.bedId, s]) ?? []);
  const holdByBed = new Map(data?.activeHolds.map((h) => [h.bedId, h]) ?? []);
  const vacantBeds = data?.beds.filter((b) => b.status === "VACANT") ?? [];
  const searchLower = roomSearch.trim().toLowerCase();

  const visibleRooms = (data?.rooms ?? [])
    .map((room) => {
      const allRoomBeds = (data?.beds ?? []).filter((b) => b.roomId === room.id);
      const roomBeds = allRoomBeds.filter((b) => {
        if (statusFilter !== "ALL" && b.status !== statusFilter) return false;
        if (!searchLower) return true;
        const stay = stayByBed.get(b.id);
        const hold = holdByBed.get(b.id);
        return (
          room.roomNumber.toLowerCase().includes(searchLower) ||
          b.bedCode.toLowerCase().includes(searchLower) ||
          stay?.residentName.toLowerCase().includes(searchLower) ||
          hold?.residentName.toLowerCase().includes(searchLower)
        );
      });
      return { room, roomBeds, allRoomBeds };
    })
    .filter((entry) => entry.roomBeds.length > 0);

  const roomsPager = usePagination(visibleRooms, 9);

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Inventory"
        title="Rooms & Beds"
        description="Prevents double booking. Cleaning and maintenance beds are not counted as available."
        actions={
          <>
            <Select
              aria-label="Select property"
              className="h-9 w-full sm:w-60 text-xs"
              value={propertyId}
              onChange={(e) => {
                const nextId = e.target.value;
                setLoading(true);
                setPropertyId(nextId);
                void loadRooms(nextId);
              }}
            >
              {properties.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} ({p.code})
                </option>
              ))}
            </Select>
            <Button
              size="sm"
              onClick={() => {
                setAddRoomError(null);
                setShowAddRoom(true);
              }}
            >
              <Plus className="h-4 w-4" /> Add Room &amp; Beds
            </Button>
          </>
        }
      />

      {error && <Alert variant="destructive">{error}</Alert>}

      {loading && !data ? (
        <CardGridSkeleton count={6} />
      ) : (
        data && (
          <>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
              {[
                { label: "Total Beds", val: data.occupancy.physicalCapacity },
                { label: "Rentable Beds", val: data.occupancy.sellableCapacity },
                { label: "Vacant", val: data.occupancy.vacantCount },
                { label: "Occupied", val: data.occupancy.occupiedCount },
                { label: "Reserved", val: data.occupancy.reservedCount },
                {
                  label: "Cleaning / Repairs",
                  val: `${data.occupancy.cleaningCount} / ${data.occupancy.maintenanceCount}`,
                },
              ].map((item) => (
                <Card key={item.label}>
                  <CardContent className="p-3.5">
                    <p className="text-xs text-muted-foreground">{item.label}</p>
                    <p className="text-xl font-bold mt-0.5 tabular-nums">{item.val}</p>
                  </CardContent>
                </Card>
              ))}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap gap-1.5">
                {["ALL", "VACANT", "OCCUPIED", "RESERVED", "CLEANING", "MAINTENANCE"].map(
                  (st) => (
                    <Button
                      key={st}
                      size="sm"
                      variant={statusFilter === st ? "default" : "outline"}
                      onClick={() => setStatusFilter(st)}
                    >
                      {st === "ALL" ? "All" : st.charAt(0) + st.slice(1).toLowerCase()}
                    </Button>
                  )
                )}
              </div>
              <div className="relative w-full sm:w-64">
                <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
                <Input
                  type="search"
                  placeholder="Filter room, bed, resident..."
                  className="pl-9 h-9 text-xs"
                  value={roomSearch}
                  onChange={(e) => setRoomSearch(e.target.value)}
                />
              </div>
            </div>

            <ActionFeedback
              feedback={boardFeedback}
              onDismiss={() => setBoardFeedback(null)}
            />

            {data.rooms.length === 0 ? (
              <EmptyState
                icon={BedDouble}
                title="No Rooms Configured"
                description="Add your first room and beds to start tracking occupancy and allocations."
                action={
                  <Button size="sm" onClick={() => setShowAddRoom(true)}>
                    <Plus className="h-4 w-4" /> Add Room & Beds
                  </Button>
                }
              />
            ) : (
              <>
              <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {roomsPager.pagedItems.map(({ room, roomBeds, allRoomBeds }) => {
                  const roomOccupied = allRoomBeds.filter(
                    (b) => b.status === "OCCUPIED"
                  ).length;

                  return (
                    <Card key={room.id} className="overflow-hidden">
                      <CardHeader className="pb-2.5 bg-muted/30 border-b">
                        <div className="flex items-center justify-between gap-2">
                          <CardTitle>Room {room.roomNumber}</CardTitle>
                          <div className="flex items-center gap-1.5">
                            <span className="text-[11px] rounded-full bg-secondary px-2 py-0.5 font-medium tabular-nums text-muted-foreground">
                              {roomOccupied}/{allRoomBeds.length} Occupied
                            </span>
                            {room.isAccessible && (
                              <span className="text-[11px] rounded-full bg-primary/10 px-2 py-0.5 text-primary font-medium">
                                Accessible
                              </span>
                            )}
                          </div>
                        </div>
                        <CardDescription>{roomBeds.length} bed(s) visible</CardDescription>
                      </CardHeader>
                      <CardContent className="space-y-3 pt-4">
                        {roomBeds.map((bed) => {
                          const stay = stayByBed.get(bed.id);
                          const hold = holdByBed.get(bed.id);
                          const stripeClass =
                            bed.status === "VACANT"
                              ? "border-l-4 border-l-emerald-500"
                              : bed.status === "OCCUPIED"
                                ? "border-l-4 border-l-blue-600"
                                : bed.status === "RESERVED"
                                  ? "border-l-4 border-l-amber-500"
                                  : bed.status === "CLEANING"
                                    ? "border-l-4 border-l-purple-500"
                                    : "border-l-4 border-l-red-500";
                          const occupantName = stay?.residentName ?? hold?.residentName;
                          const initials = occupantName
                            ? occupantName
                                .split(/\s+/)
                                .slice(0, 2)
                                .map((n) => n[0]?.toUpperCase() ?? "")
                                .join("")
                            : null;

                          return (
                            <div
                              key={bed.id}
                              className={`rounded-xl border p-3.5 space-y-2.5 bg-card hover:-translate-y-0.5 hover:shadow-md transition-all duration-150 ${stripeClass}`}
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-semibold text-sm">{bed.bedCode}</span>
                                <BedStatusBadge status={bed.status} />
                              </div>
                              <div className="text-xs text-muted-foreground flex justify-between tabular-nums">
                                <span>Rent: {formatINR(bed.monthlyRentPaise)}/mo</span>
                                <span>Deposit: {formatINR(bed.depositPaise)}</span>
                              </div>
                              {stay && (
                                <div className="flex items-center gap-2 text-xs font-medium text-foreground">
                                  <span className="h-6 w-6 rounded-full bg-primary/10 text-primary text-[10px] font-bold flex items-center justify-center shrink-0">
                                    {initials}
                                  </span>
                                  <span className="truncate">{stay.residentName}</span>
                                </div>
                              )}
                              {hold && (
                                <div className="flex items-center gap-2 text-xs font-medium text-amber-700 dark:text-amber-300">
                                  <span className="h-6 w-6 rounded-full bg-amber-500/15 text-amber-700 dark:text-amber-300 text-[10px] font-bold flex items-center justify-center shrink-0">
                                    {initials}
                                  </span>
                                  <span className="truncate">Held: {hold.residentName}</span>
                                </div>
                              )}
                              {bed.notes && (
                                <p className="text-[11px] text-muted-foreground">{bed.notes}</p>
                              )}

                              <div className="flex flex-wrap gap-1.5 pt-1">
                                {bed.status === "VACANT" && (
                                  <>
                                    <Button
                                      size="sm"
                                      variant="outline"
                                      onClick={() => {
                                        setSelectedBed(bed);
                                        setActionType("RESERVE");
                                      }}
                                    >
                                      Reserve
                                    </Button>
                                    <Button
                                      size="sm"
                                      onClick={() => {
                                        setSelectedBed(bed);
                                        setActionType("CHECKIN");
                                      }}
                                    >
                                      Check In
                                    </Button>
                                    <Button
                                      size="sm"
                                      variant="ghost"
                                      isLoading={busyBedId === bed.id}
                                      disabled={Boolean(busyBedId)}
                                      onClick={() =>
                                        void toggleBedStatus(bed.id, "MAINTENANCE")
                                      }
                                    >
                                      Block for Repair
                                    </Button>
                                  </>
                                )}
                                {bed.status === "RESERVED" && hold && (
                                  <>
                                    <Button
                                      size="sm"
                                      onClick={() => {
                                        setSelectedBed(bed);
                                        setActionType("CHECKIN");
                                      }}
                                    >
                                      Confirm Arrival
                                    </Button>
                                    <Button
                                      size="sm"
                                      variant="outline"
                                      isLoading={busyBedId === bed.id}
                                      disabled={Boolean(busyBedId)}
                                      onClick={() => void cancelHold(hold.holdId, bed.id)}
                                    >
                                      Cancel Hold
                                    </Button>
                                  </>
                                )}
                                {bed.status === "OCCUPIED" && stay && (
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    onClick={() => {
                                      setSelectedBed(bed);
                                      setActionType("TRANSFER");
                                    }}
                                  >
                                    <ArrowRightLeft className="h-3.5 w-3.5" /> Transfer Bed
                                  </Button>
                                )}
                                {(bed.status === "MAINTENANCE" ||
                                  bed.status === "CLEANING") && (
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    isLoading={busyBedId === bed.id}
                                    disabled={Boolean(busyBedId)}
                                    onClick={() => void toggleBedStatus(bed.id, "VACANT")}
                                  >
                                    Mark Ready (Vacant)
                                  </Button>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </CardContent>
                    </Card>
                  );
                })}
              </div>
              <PaginationControls
                page={roomsPager.page}
                totalPages={roomsPager.totalPages}
                totalItems={roomsPager.totalItems}
                pageSize={roomsPager.pageSize}
                onPageChange={roomsPager.setPage}
                onPageSizeChange={roomsPager.setPageSize}
                pageSizeOptions={[6, 9, 18, 36]}
                itemLabel="rooms"
              />
              </>
            )}
          </>
        )
      )}

      {/* Add Room Modal */}
      <Dialog
        open={showAddRoom}
        onOpenChange={(open) => {
          setShowAddRoom(open);
          if (!open) setAddRoomError(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Create Room & Beds</DialogTitle>
            <DialogDescription>
              Automatically creates a code for each bed and respects your plan bed limit.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={createRoom} className="space-y-4">
            {addRoomError && <Alert variant="destructive">{addRoomError}</Alert>}
            <div className="grid sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label htmlFor="r-num">Room Number</Label>
                <Input
                  id="r-num"
                  required
                  value={roomForm.roomNumber}
                  onChange={(e) =>
                    setRoomForm({ ...roomForm, roomNumber: e.target.value })
                  }
                  placeholder="105"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="r-cap">Bed Capacity</Label>
                <Input
                  id="r-cap"
                  type="number"
                  min={1}
                  max={12}
                  required
                  value={roomForm.capacity}
                  onChange={(e) =>
                    setRoomForm({ ...roomForm, capacity: Number(e.target.value) })
                  }
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="r-rent">Monthly Rent (INR)</Label>
                <Input
                  id="r-rent"
                  required
                  value={roomForm.monthlyRentRupees}
                  onChange={(e) =>
                    setRoomForm({ ...roomForm, monthlyRentRupees: e.target.value })
                  }
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="r-dep">Security Deposit (INR)</Label>
                <Input
                  id="r-dep"
                  required
                  value={roomForm.depositRupees}
                  onChange={(e) =>
                    setRoomForm({ ...roomForm, depositRupees: e.target.value })
                  }
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setShowAddRoom(false)}
              >
                Cancel
              </Button>
              <Button type="submit" isLoading={submitting}>
                Create Room
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Bed Action Modal */}
      <Dialog
        open={Boolean(selectedBed && actionType)}
        onOpenChange={(open) => {
          if (!open) {
            setActionType(null);
            setSelectedBed(null);
            setBedActionError(null);
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {actionType === "RESERVE"
                ? `Reserve Bed ${selectedBed?.bedCode}`
                : actionType === "CHECKIN"
                  ? `Check In to ${selectedBed?.bedCode}`
                  : `Bed Transfer from ${selectedBed?.bedCode}`}
            </DialogTitle>
          </DialogHeader>
          <form onSubmit={submitBedAction} className="space-y-4">
            {bedActionError && <Alert variant="destructive">{bedActionError}</Alert>}
            {(actionType === "RESERVE" ||
              (actionType === "CHECKIN" &&
                selectedBed &&
                !holdByBed.get(selectedBed.id))) && (
              <div className="space-y-1.5">
                <Label htmlFor="act-res">Select Resident</Label>
                <Select
                  id="act-res"
                  required
                  value={selectedResidentId}
                  onChange={(e) => setSelectedResidentId(e.target.value)}
                >
                  <option value="">-- Choose resident --</option>
                  {residentsList.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.fullName} ({r.phone})
                    </option>
                  ))}
                </Select>
              </div>
            )}

            {actionType === "TRANSFER" && (
              <>
                <div className="space-y-1.5">
                  <Label htmlFor="tr-target">Target Vacant Bed</Label>
                  <Select
                    id="tr-target"
                    required
                    value={transferTargetBedId}
                    onChange={(e) => setTransferTargetBedId(e.target.value)}
                  >
                    <option value="">-- Choose vacant bed --</option>
                    {vacantBeds.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.bedCode} ({formatINR(b.monthlyRentPaise)}/mo)
                      </option>
                    ))}
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="tr-reason">Transfer Reason</Label>
                  <Input
                    id="tr-reason"
                    required
                    value={transferReason}
                    onChange={(e) => setTransferReason(e.target.value)}
                    placeholder="e.g. Requested single AC room upgrade"
                  />
                </div>
              </>
            )}

            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setActionType(null);
                  setSelectedBed(null);
                }}
              >
                Cancel
              </Button>
              <Button type="submit" isLoading={submitting}>
                Confirm
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
