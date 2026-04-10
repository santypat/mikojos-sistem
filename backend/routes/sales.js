import express from 'express';
import Sale from '../models/Sale.js';
import Product from '../models/Product.js';
import Inventory from '../models/Inventory.js';
import Shift from '../models/Shift.js';
import { protect } from '../middleware/auth.js';

const router = express.Router();

// Crear venta
router.post('/', protect, async (req, res) => {
  try {
    const { items, paymentMethod } = req.body;

    if (!items || items.length === 0) {
      return res.status(400).json({ message: 'Debe incluir al menos un producto' });
    }

    // Validar y obtener información de productos
    const saleItems = [];
    let total = 0;

    for (const item of items) {
      const product = await Product.findById(item.product).populate('preparation.ingredient');
      
      if (!product) {
        return res.status(404).json({ message: `Producto ${item.product} no encontrado` });
      }

      if (!product.isActive) {
        return res.status(400).json({ message: `Producto ${product.name} no está disponible` });
      }

      // Verificar y descontar inventario
      for (const prep of product.preparation) {
        const requiredQuantity = prep.quantity * item.quantity;
        const ingredient = await Inventory.findById(prep.ingredient._id);

        if (ingredient.quantity < requiredQuantity) {
          return res.status(400).json({ 
            message: `Stock insuficiente de ${ingredient.name} para ${product.name}` 
          });
        }

        // Descontar del inventario
        ingredient.quantity -= requiredQuantity;
        await ingredient.save();
      }

      const subtotal = product.price * item.quantity;
      total += subtotal;

      saleItems.push({
        product: product._id,
        productName: product.name,
        quantity: item.quantity,
        price: product.price,
        subtotal
      });
    }

    // Crear la venta
    const sale = await Sale.create({
      items: saleItems,
      total,
      paymentMethod,
      seller: req.user._id,
      sellerName: req.user.fullName
    });

    // Actualizar turno activo
    const activeShift = await Shift.findOne({ 
      user: req.user._id, 
      isActive: true 
    });

    if (activeShift) {
      activeShift.totalSales += total;
      activeShift.salesCount += 1;
      await activeShift.save();
    }

    await sale.populate('items.product');

    res.status(201).json(sale);
  } catch (error) {
    console.error('Error creando venta:', error);
    res.status(500).json({ message: 'Error del servidor', error: error.message });
  }
});

// Obtener todas las ventas
router.get('/', protect, async (req, res) => {
  try {
    const { startDate, endDate, seller } = req.query;

    const filter = {};
    
    if (startDate || endDate) {
      filter.date = {};
      if (startDate) filter.date.$gte = new Date(startDate);
      if (endDate) {
        const end = new Date(endDate);
        end.setHours(23, 59, 59, 999);
        filter.date.$lte = end;
      }
    }

    if (seller) {
      filter.seller = seller;
    }

    const sales = await Sale.find(filter)
      .populate('seller', 'fullName')
      .populate('items.product')
      .sort('-date');

    res.json(sales);
  } catch (error) {
    console.error('Error obteniendo ventas:', error);
    res.status(500).json({ message: 'Error del servidor' });
  }
});

// Obtener venta por ID
router.get('/:id', protect, async (req, res) => {
  try {
    const sale = await Sale.findById(req.params.id)
      .populate('seller', 'fullName')
      .populate('items.product');

    if (!sale) {
      return res.status(404).json({ message: 'Venta no encontrada' });
    }

    res.json(sale);
  } catch (error) {
    console.error('Error obteniendo venta:', error);
    res.status(500).json({ message: 'Error del servidor' });
  }
});

export default router;
