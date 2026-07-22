// TypeScript Method Override Demo
// Demonstrates proper override keyword usage, polymorphism, and Liskov Substitution Principle

abstract class Animal {
  protected name: string;
  protected species: string;

  constructor(name: string, species: string) {
    this.name = name;
    this.species = species;
  }

  // Abstract method - must be implemented by subclasses
  abstract makeSound(): string;

  // Virtual method - can be overridden
  move(): string {
    return `${this.name} moves in some way`;
  }

  // Final method - cannot be overridden (TypeScript doesn't have 'final' keyword, but we document it)
  getIdentity(): string {
    return `${this.name} (${this.species})`;
  }

  // Getter with protected setter
  getName(): string {
    return this.name;
  }
}

class Dog extends Animal {
  private breed: string;

  constructor(name: string, breed: string) {
    super(name, 'Canis lupus familiaris');
    this.breed = breed;
  }

  // Required override - abstract method implementation
  override makeSound(): string {
    return 'Woof!';
  }

  // Optional override - extending base behavior
  override move(): string {
    return `${super.move()} by running on four legs`;
  }

  // New method specific to Dog
  fetch(item: string): string {
    return `${this.name} fetches the ${item}`;
  }

  getBreed(): string {
    return this.breed;
  }
}

class Cat extends Animal {
  private isIndoor: boolean;

  constructor(name: string, isIndoor: boolean = true) {
    super(name, 'Felis catus');
    this.isIndoor = isIndoor;
  }

  override makeSound(): string {
    return 'Meow!';
  }

  override move(): string {
    return `${this.name} moves silently on soft paws`;
  }

  // Method overloading (simulated with optional params)
  sleep(hours?: number): string {
    const h = hours ?? 16;
    return `${this.name} sleeps for ${h} hours`;
  }
}

class Bird extends Animal {
  private canFly: boolean;

  constructor(name: string, canFly: boolean = true) {
    super(name, 'Aves');
    this.canFly = canFly;
  }

  override makeSound(): string {
    return this.canFly ? 'Tweet!' : 'Squawk!';
  }

  override move(): string {
    return this.canFly 
      ? `${this.name} flies through the air`
      : `${this.name} waddles on the ground`;
  }

  // Demonstration of accessing protected members
  getSpeciesInfo(): string {
    return `Species: ${this.species} | Can fly: ${this.canFly}`;
  }
}

// Polymorphism demonstration
function makeAnimalSound(animal: Animal): void {
  console.log(`${animal.getName()} says: ${animal.makeSound()}`);
  console.log(`Movement: ${animal.move()}`);
  console.log(`Identity: ${animal.getIdentity()}`);
  console.log('---');
}

// Type narrowing with instanceof
function describeAnimal(animal: Animal): string {
  if (animal instanceof Dog) {
    return `${animal.getName()} is a ${animal.getBreed()} dog`;
  }
  if (animal instanceof Cat) {
    return `${animal.getName()} is a ${animal.sleep() ? 'sleepy' : 'awake'} cat`;
  }
  if (animal instanceof Bird) {
    return animal.getSpeciesInfo();
  }
  return `Unknown animal: ${animal.getName()}`;
}

// Usage
const animals: Animal[] = [
  new Dog('Rex', 'German Shepherd'),
  new Dog('Buddy', 'Golden Retriever'),
  new Cat('Whiskers', true),
  new Cat('Shadow', false),
  new Bird('Tweety', true),
  new Bird('Penguin', false),
];

console.log('=== Polymorphism Demo ===\n');
animals.forEach(makeAnimalSound);

console.log('\n=== Type Narrowing Demo ===\n');
animals.forEach(a => console.log(describeAnimal(a)));

// Override keyword prevents accidental signature mismatches
// This would cause a compile error:
// class BadDog extends Dog {
//   override makeSound(): number { return 42; } // Error: return type mismatch
// }

// Abstract class prevents instantiation
// const generic = new Animal('Generic', 'Unknown'); // Error: Cannot create instance of abstract class

export { Animal, Dog, Cat, Bird, makeAnimalSound, describeAnimal };