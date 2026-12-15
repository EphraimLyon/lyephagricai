package main

import (
	"log"
	"net/http"
	"os"

	"github.com/gin-gonic/gin"
	"github.com/lyeph/vehicle-sharing-platform/booking-service/internal/database"
	"github.com/lyeph/vehicle-sharing-platform/booking-service/internal/handlers"
)

func main() {
	instanceID := os.Getenv("INSTANCE_ID")
	if instanceID == "" {
		instanceID = "booking-default"
	}

	port := os.Getenv("PORT")
	if port == "" {
		port = "8080"
	}

	db, err := database.Connect(os.Getenv("DATABASE_URL"))
	if err != nil {
		log.Fatalf("Database connection failed: %v", err)
	}
	defer db.Close()

	gin.SetMode(gin.ReleaseMode)

	router := gin.New()
	router.Use(gin.Logger(), gin.Recovery())

	router.GET("/health", func(c *gin.Context) {
		c.JSON(http.StatusOK, gin.H{
			"status":  "healthy",
			"service": "booking-service",
		})
	})

	router.GET("/ready", func(c *gin.Context) {
		if err := db.Ping(c.Request.Context()); err != nil {
			c.JSON(http.StatusServiceUnavailable, gin.H{
				"status": "not ready",
			})
			return
		}

		c.JSON(http.StatusOK, gin.H{
			"status":   "ready",
			"database": "connected",
		})
	})

	router.GET("/api/v1/booking/instance", func(c *gin.Context) {
		c.JSON(http.StatusOK, gin.H{
			"service":     "booking-service",
			"instance_id": instanceID,
			"message":     "Request successfully handled by Booking Service",
		})
	})

	bookingHandler := &handlers.BookingHandler{
		DB: db,
	}

	router.POST("/api/v1/booking", bookingHandler.CreateBooking)

	router.GET("/api/v1/booking/vehicle/:vehicleID/availability",
		bookingHandler.CheckAvailability)

	router.GET("/api/v1/booking/:id",
		bookingHandler.GetBooking)

	router.PATCH("/api/v1/booking/:id/status",
		bookingHandler.UpdateBookingStatus)

	log.Printf(
		"Booking Service instance %s listening on port %s",
		instanceID,
		port,
	)

	if err := router.Run(":" + port); err != nil {
		log.Fatal(err)
	}
}
