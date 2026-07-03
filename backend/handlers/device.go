package handlers

import (
	"net/http"

	"github.com/android-manager/backend/adb"
	"github.com/gin-gonic/gin"
)

// GetDevice retorna la información del dispositivo Android conectado (marca, modelo, versión).
// Si no hay dispositivo autorizado, retorna { authorized: false } con HTTP 200.
// Consumido por el frontend en Step 3 (auto-avance al detectar dispositivo autorizado).
func (h *Handler) GetDevice(c *gin.Context) {
	serial := h.ResolveSerial()
	if serial == "" {
		c.JSON(http.StatusOK, gin.H{"authorized": false})
		return
	}
	info, err := adb.GetDeviceInfo(h.AdbPath, serial)
	if err != nil {
		c.JSON(http.StatusOK, gin.H{"authorized": false})
		return
	}
	c.JSON(http.StatusOK, info)
}
