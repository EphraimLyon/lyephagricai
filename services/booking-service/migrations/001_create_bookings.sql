
CREATE EXTENSION IF NOT EXISTS btree_gist;

CREATE TABLE IF NOT EXISTS bookings (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    vehicle_id UUID NOT NULL,
    renter_id UUID NOT NULL,
    owner_id UUID NOT NULL,

    start_at TIMESTAMPTZ NOT NULL,
    end_at TIMESTAMPTZ NOT NULL,

    total_amount NUMERIC(12, 2) NOT NULL,
    currency VARCHAR(3) NOT NULL DEFAULT 'NGN',

    status VARCHAR(20) NOT NULL DEFAULT 'PENDING',

    idempotency_key VARCHAR(100),

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT booking_valid_dates
        CHECK (end_at > start_at),

    CONSTRAINT booking_valid_amount
        CHECK (total_amount >= 0),

    CONSTRAINT booking_valid_participants
        CHECK (renter_id <> owner_id),

    CONSTRAINT booking_valid_status
        CHECK (
            status IN (
                'PENDING',
                'CONFIRMED',
                'CANCELLED',
                'REJECTED',
                'COMPLETED',
                'EXPIRED'
            )
        ),

    CONSTRAINT booking_idempotency_unique
        UNIQUE (renter_id, idempotency_key)
);

-- Prevent overlapping pending or confirmed bookings
-- for the same vehicle.
ALTER TABLE bookings
ADD CONSTRAINT prevent_vehicle_booking_overlap
EXCLUDE USING GIST (
    vehicle_id WITH =,
    tstzrange(start_at, end_at, '[)') WITH &&
)
WHERE (status IN ('PENDING', 'CONFIRMED'));

CREATE INDEX IF NOT EXISTS idx_bookings_vehicle
    ON bookings(vehicle_id);

CREATE INDEX IF NOT EXISTS idx_bookings_renter
    ON bookings(renter_id);

CREATE INDEX IF NOT EXISTS idx_bookings_owner
    ON bookings(owner_id);

CREATE INDEX IF NOT EXISTS idx_bookings_status
    ON bookings(status);
