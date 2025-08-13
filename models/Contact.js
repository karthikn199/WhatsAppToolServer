module.exports = (sequelize, DataTypes) => {
  const Contact = sequelize.define('Contact', {
    name: DataTypes.STRING,
    phone: DataTypes.STRING,
    email: DataTypes.STRING
  }, {});
  
  Contact.associate = function(models) {
    Contact.belongsTo(models.User, {
      foreignKey: 'userId',
      as: 'user'
    });
  };
  return Contact;
};