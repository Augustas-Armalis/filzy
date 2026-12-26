import { memo, useCallback, useMemo, useRef } from "react";
import { lookOf } from "@/pages/movie/theatre/faces";
import { rowZ, screenOf, seatName, seatNear, seatsPerRow, seatX } from "@/pages/movie/theatre/rooms";
import { isTurned } from "@/pages/movie/theatre/turned";

/*
  The seat map, drawn in metres. You do not have to hit a seat: press anywhere
  and slide, the nearest one follows your finger and the room shows its view.
*/
const Seats = memo(function Seats({ room }) {
  const size = room.seats.pitch * 0.72;
  const marks = [];
  for (let row = 0; row < room.seats.rows; row += 1) {
    for (let seat = 1; seat <= seatsPerRow(room); seat += 1) {
      const x = seatX(room, seat);
      marks.push(<rect key={`${row}-${seat}`} x={x - size / 2} y={rowZ(room, row, x) - size / 2} width={size} height={size} rx={size * 0.3} />);
    }
  }
  return <g className="af-seats__all">{marks}</g>;
});

export function SeatMap({ room, seat, aimed, friends = [], onSeat, onAim }) {
  const svg = useRef(null);
  const box = useMemo(() => {
    const last = seatsPerRow(room);
    const half = Math.max(seatX(room, last) + room.seats.pitch, screenOf(room).width / 2) + 0.3;
    const near = rowZ(room, 0, seatX(room, last)) - room.seats.pitch;
    const gap = half * 0.14;
    const top = near - gap;
    const bottom = rowZ(room, room.seats.rows - 1) + room.seats.pitch;
    return { x: -half, y: top - 0.4, width: half * 2, height: bottom - top + 0.5, screen: top };
  }, [room]);

  const near = useCallback((event) => {
    const { left, right, top, width, height } = svg.current.getBoundingClientRect();
    const turned = isTurned(svg.current);
    const across = turned ? (event.clientY - top) / height : (event.clientX - left) / width;
    const down = turned ? (right - event.clientX) / width : (event.clientY - top) / height;
    return seatNear(room, box.x + across * box.width, box.y + down * box.height);
  }, [box, room]);

  const size = room.seats.pitch;
  const spot = (choice) => { const x = seatX(room, choice.seat); return { transform: `translate(${x}px, ${rowZ(room, choice.row, x)}px)` }; };
  const screen = screenOf(room).width / 2;
  return (
    <svg
      ref={svg}
      className="af-seats"
      viewBox={`${box.x} ${box.y} ${box.width} ${box.height}`}
      style={{ aspectRatio: box.width / box.height }}
      role="img"
      aria-label={`Seat map, ${seatName(seat)} chosen${friends.length > 1 ? `, ${friends.length - 1} ${friends.length === 2 ? "friend" : "friends"} seated` : ""}. Arrow keys move between seats.`}
      onPointerDown={(event) => { event.preventDefault(); event.currentTarget.setPointerCapture(event.pointerId); onSeat(near(event)); }}
      onPointerMove={(event) => { if (event.currentTarget.hasPointerCapture(event.pointerId)) onSeat(near(event)); else if (event.pointerType === "mouse") onAim(near(event)); }}
      onPointerLeave={() => onAim(null)}
    >
      <path className="af-seats__screen" d={`M ${-screen} ${box.screen + 0.25} Q 0 ${box.screen - 0.25} ${screen} ${box.screen + 0.25}`} vectorEffect="non-scaling-stroke" />
      <Seats room={room} />
      {aimed && <g className="af-seats__aimed" style={spot(aimed)}><rect x={-size / 2} y={-size / 2} width={size} height={size} rx={size * 0.3} /></g>}
      {friends.filter((friend) => !friend.me).map((friend) => <circle key={friend.id} className="af-seats__friend" style={spot(friend)} r={size * 0.5} fill={lookOf(friend.look).shirtCss} />)}
      <g className="af-seats__mine" style={spot(seat)}>
        <rect x={-size * 0.62} y={-size * 0.62} width={size * 1.24} height={size * 1.24} rx={size * 0.36} />
      </g>
    </svg>
  );
}
